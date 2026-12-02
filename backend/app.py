import base64
import difflib
import math
import os
import re
import unicodedata
import uuid
from datetime import datetime, timedelta, timezone
from functools import wraps

import bcrypt
import jwt
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS
from pymongo import MongoClient, ReturnDocument
from pymongo.errors import ConfigurationError, DuplicateKeyError, PyMongoError

load_dotenv()

DONATION_STATUSES = ("Available", "Accepted", "Picked Up", "Delivered", "Completed")
STATUS_TRANSITIONS = {
    "Accepted": "Picked Up",
    "Picked Up": "Delivered",
    "Delivered": "Completed",
}
FOOD_CATEGORIES = (
    "Prepared Meals",
    "Bakery",
    "Produce",
    "Dairy",
    "Packaged Food",
    "Other",
)
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MAX_IMAGE_BYTES = 2 * 1024 * 1024

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 4 * 1024 * 1024
CORS(
    app,
    resources={r"/api/*": {"origins": [
        origin.strip() for origin in os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",") if origin.strip()
    ]}},
)

_mongo_client = None
_database = None
_indexes_ready = False


def get_jwt_secret():
    return os.getenv("JWT_SECRET_KEY") or os.getenv("JWT_SECRET", "")


def log_mongo_error(context, error):
    message = re.sub(
        r"(mongodb(?:\+srv)?://)[^@\s]+@",
        r"\1[REDACTED]@",
        str(error),
        flags=re.IGNORECASE,
    )
    app.logger.error("%s failed (%s): %s", context, type(error).__name__, message)


def utc_now():
    return datetime.now(timezone.utc)


def as_utc(value):
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def get_database():
    global _mongo_client, _database, _indexes_ready
    uri = os.getenv("MONGO_URI", "").strip()
    if not uri:
        raise ConfigurationError("MONGO_URI must be configured.")
    database_name = os.getenv("MONGO_DB_NAME", "foodrescue_ai").strip()
    if not database_name:
        raise ConfigurationError("MONGO_DB_NAME must not be empty.")
    if _mongo_client is None:
        _mongo_client = MongoClient(
            uri,
            connectTimeoutMS=5000,
            serverSelectionTimeoutMS=5000,
            socketTimeoutMS=20000,
            tz_aware=True,
        )
        _database = _mongo_client[database_name]
    _mongo_client.admin.command("ping")
    if not _indexes_ready:
        _database.users.create_index("email", unique=True)
        _database.donations.create_index([("status", 1), ("expires_at", 1)])
        _database.donations.create_index([("donor_id", 1), ("created_at", -1)])
        _database.donations.create_index([("accepted_by", 1), ("status", 1)])
        _indexes_ready = True
    return _database


def response_error(message, status=400):
    return jsonify({"error": message}), status


def json_payload():
    payload = request.get_json(silent=True)
    return payload if isinstance(payload, dict) else {}


def serialize(document):
    if document is None:
        return None
    result = dict(document)
    result.pop("_id", None)
    for key, value in tuple(result.items()):
        if isinstance(value, datetime):
            result[key] = as_utc(value).isoformat()
    return result


def parse_datetime(value, field_name):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{field_name} is required.")
    try:
        parsed = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"{field_name} must be a valid date and time.") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def clean_text(payload, field, label, maximum=240, required=True):
    value = payload.get(field, "")
    if value is None:
        value = ""
    if not isinstance(value, str):
        raise ValueError(f"{label} must be text.")
    value = value.strip()
    if required and not value:
        raise ValueError(f"{label} is required.")
    if len(value) > maximum:
        raise ValueError(f"{label} must be {maximum} characters or fewer.")
    return value


def parse_coordinate(value, label, minimum, maximum):
    if value in (None, ""):
        return None
    try:
        coordinate = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"{label} must be a number.") from exc
    if not math.isfinite(coordinate) or not minimum <= coordinate <= maximum:
        raise ValueError(f"{label} is outside the valid range.")
    return coordinate


def validate_email(payload):
    email = clean_text(payload, "email", "Email", 254).lower()
    if not EMAIL_PATTERN.fullmatch(email):
        raise ValueError("Enter a valid email address.")
    return email


def validate_registration(payload):
    role = payload.get("role")
    if role not in ("donor", "ngo"):
        raise ValueError("Choose either Food Donor or NGO.")

    password = payload.get("password")
    if not isinstance(password, str) or not 10 <= len(password.encode("utf-8")) <= 72:
        raise ValueError("Password must be between 10 and 72 bytes.")

    user = {
        "_id": str(uuid.uuid4()),
        "role": role,
        "email": validate_email(payload),
        "phone": clean_text(payload, "phone", "Phone number", 40),
        "address": clean_text(payload, "address", "Address", 500),
        "location": clean_text(payload, "location", "Location", 160),
        "created_at": utc_now(),
    }
    if not 7 <= len(re.sub(r"\D", "", user["phone"])) <= 15:
        raise ValueError("Enter a valid phone number.")
    latitude = parse_coordinate(payload.get("latitude"), "Latitude", -90, 90)
    longitude = parse_coordinate(payload.get("longitude"), "Longitude", -180, 180)
    if (latitude is None) != (longitude is None):
        raise ValueError("Provide both latitude and longitude, or neither.")
    if latitude is not None:
        user.update({"latitude": latitude, "longitude": longitude})

    ngo_profile = None
    if role == "donor":
        user["name"] = clean_text(payload, "name", "Full name", 120)
    else:
        organization = clean_text(payload, "organizationName", "Organization name", 160)
        contact = clean_text(payload, "contactPerson", "Contact person", 120)
        registration_details = clean_text(
            payload, "registrationDetails", "Registration details", 500, required=False
        )
        categories = payload.get("categories", [])
        if not isinstance(categories, list) or any(
            category not in FOOD_CATEGORIES for category in categories
        ):
            raise ValueError("Choose valid food categories.")
        capacity = payload.get("capacity", 100)
        try:
            if isinstance(capacity, bool) or not float(capacity).is_integer():
                raise ValueError
            capacity = int(capacity)
        except (TypeError, ValueError) as exc:
            raise ValueError("Maximum meal capacity must be a whole number.") from exc
        if not 1 <= capacity <= 100000:
            raise ValueError("Maximum meal capacity must be between 1 and 100000.")
        user["name"] = organization
        ngo_profile = {
            "_id": user["_id"],
            "user_id": user["_id"],
            "organization_name": organization,
            "contact_person": contact,
            "registration_details": registration_details,
            "capacity": capacity,
            "categories": categories,
            "address": user["address"],
            "location": user["location"],
            "created_at": user["created_at"],
        }
        if latitude is not None:
            ngo_profile.update({"latitude": latitude, "longitude": longitude})
    return user, ngo_profile, password


def public_user(user):
    return {
        "id": user["_id"],
        "name": user.get("name", ""),
        "email": user["email"],
        "phone": user.get("phone", ""),
        "role": user["role"],
        "address": user.get("address", ""),
        "location": user.get("location", ""),
    }


def issue_token(user):
    secret = get_jwt_secret()
    if len(secret) < 32:
        raise RuntimeError(
            "JWT_SECRET_KEY must be set to a random value of at least 32 characters."
        )
    return jwt.encode(
        {
            "sub": user["_id"],
            "role": user["role"],
            "iat": utc_now(),
            "exp": utc_now() + timedelta(hours=12),
        },
        secret,
        algorithm="HS256",
    )


def require_auth(*roles):
    def decorate(handler):
        @wraps(handler)
        def wrapped(*args, **kwargs):
            authorization = request.headers.get("Authorization", "")
            scheme, _, token = authorization.partition(" ")
            if scheme.lower() != "bearer" or not token:
                return response_error("Sign in to continue.", 401)
            secret = get_jwt_secret()
            if len(secret) < 32:
                return response_error(
                    "Authentication is not configured. Set a secure JWT_SECRET_KEY.", 503
                )
            try:
                claims = jwt.decode(token, secret, algorithms=["HS256"])
            except jwt.ExpiredSignatureError:
                return response_error("Your session has expired. Please sign in again.", 401)
            except jwt.InvalidTokenError:
                return response_error("Your session is invalid. Please sign in again.", 401)
            user = get_database().users.find_one({"_id": claims.get("sub")})
            if not user:
                return response_error("Account not found. Please sign in again.", 401)
            if roles and user["role"] not in roles:
                return response_error("You do not have permission to perform this action.", 403)
            request.current_user = user
            return handler(*args, **kwargs)

        return wrapped
    return decorate


def validate_donation(payload):
    food_name = clean_text(payload, "foodName", "Food name", 120)
    category = payload.get("category")
    if category not in FOOD_CATEGORIES:
        raise ValueError("Choose a valid food category.")
    try:
        if isinstance(payload.get("quantity"), bool) or isinstance(payload.get("servings"), bool):
            raise ValueError
        quantity = float(payload.get("quantity"))
        raw_servings = float(payload.get("servings"))
        if not raw_servings.is_integer():
            raise ValueError
        servings = int(raw_servings)
    except (TypeError, ValueError) as exc:
        raise ValueError("Quantity and servings must be valid numbers.") from exc
    if not math.isfinite(quantity) or not 0 < quantity <= 100000:
        raise ValueError("Quantity must be greater than 0 and no more than 100000.")
    if not 1 <= servings <= 100000:
        raise ValueError("People served must be between 1 and 100000.")
    unit = payload.get("quantityUnit", "portions")
    if unit not in ("portions", "kg", "boxes", "litres"):
        raise ValueError("Choose a valid quantity unit.")
    prepared = parse_datetime(payload.get("preparationDate"), "Preparation date")
    expires = parse_datetime(payload.get("expiresAt"), "Expiry time")
    now = utc_now()
    if prepared > now + timedelta(minutes=5):
        raise ValueError("Preparation date cannot be in the future.")
    if expires <= now or expires <= prepared:
        raise ValueError("Expiry time must be after now and after the preparation date.")

    image = payload.get("image", "")
    if image:
        if not isinstance(image, str) or len(image) > MAX_IMAGE_BYTES * 4 // 3 + 120:
            raise ValueError("Food image must be smaller than 2 MB.")
        match = re.fullmatch(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)", image)
        if not match:
            raise ValueError("Upload a PNG, JPEG, or WebP food image.")
        try:
            image_size = len(base64.b64decode(match.group(2), validate=True))
        except (ValueError, base64.binascii.Error) as exc:
            raise ValueError("The uploaded image could not be read.") from exc
        if image_size > MAX_IMAGE_BYTES:
            raise ValueError("Food image must be smaller than 2 MB.")

    latitude = parse_coordinate(payload.get("latitude"), "Latitude", -90, 90)
    longitude = parse_coordinate(payload.get("longitude"), "Longitude", -180, 180)
    if (latitude is None) != (longitude is None):
        raise ValueError("Provide both latitude and longitude, or neither.")

    return {
        "food_name": food_name,
        "category": category,
        "quantity": quantity,
        "quantity_unit": unit,
        "servings": servings,
        "preparation_date": prepared,
        "expires_at": expires,
        "pickup_address": clean_text(payload, "pickupAddress", "Pickup address", 500),
        "location": clean_text(payload, "location", "Location", 160),
        "description": clean_text(payload, "description", "Description", 1000, required=False),
        "image": image,
        "latitude": latitude,
        "longitude": longitude,
    }


def haversine_km(lat1, lon1, lat2, lon2):
    earth_radius_km = 6371
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)
    value = math.sin(delta_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(
        delta_lambda / 2
    ) ** 2
    return earth_radius_km * 2 * math.atan2(math.sqrt(value), math.sqrt(1 - value))


def normalize_location(value):
    if not isinstance(value, str):
        return ""
    normalized = unicodedata.normalize("NFKD", value.casefold())
    normalized = "".join(
        character for character in normalized
        if not unicodedata.combining(character)
    )
    return " ".join(re.sub(r"[^\w]+", " ", normalized, flags=re.UNICODE).split())


def location_similarity(first, second):
    first_normalized = normalize_location(first)
    second_normalized = normalize_location(second)
    if not first_normalized or not second_normalized:
        return 0.0
    if first_normalized == second_normalized:
        return 1.0
    sequence_similarity = difflib.SequenceMatcher(
        None, first_normalized, second_normalized, autojunk=False
    ).ratio()
    first_words = set(first_normalized.split())
    second_words = set(second_normalized.split())
    word_similarity = len(first_words & second_words) / len(first_words | second_words)
    return max(sequence_similarity, word_similarity)


def rank_ngo_matches(donation, ngo_profiles, now=None):
    now = as_utc(now or utc_now())
    matches = []
    for ngo in ngo_profiles:
        categories = ngo.get("categories") or []
        if categories and donation.get("category") not in categories:
            continue

        capacity = ngo.get("capacity", 0)
        servings = donation.get("servings", 0)
        if (
            isinstance(capacity, bool)
            or isinstance(servings, bool)
            or not isinstance(capacity, (int, float))
            or not isinstance(servings, (int, float))
            or capacity < servings
            or servings <= 0
        ):
            continue

        score = 0
        reasons = []
        donation_coords = (donation.get("latitude"), donation.get("longitude"))
        ngo_coords = (ngo.get("latitude"), ngo.get("longitude"))
        if all(value is not None for value in donation_coords + ngo_coords):
            distance = haversine_km(*donation_coords, *ngo_coords)
            distance_score = max(0, 40 - min(distance, 200) / 5)
            score += distance_score
            reasons.append(f"Approximately {round(distance)} km away")
        else:
            similarity = location_similarity(
                donation.get("location", ""), ngo.get("location", "")
            )
            score += 15 + similarity * 25
            if similarity >= 0.99:
                reasons.append("Located in the same city or area")
            elif similarity >= 0.72:
                reasons.append("City or area spelling is similar")
            elif donation.get("location") and ngo.get("location"):
                reasons.append("Different city; included because the organization is eligible")
            else:
                reasons.append("Location details are incomplete; organization is eligible")

        score += 25
        reasons.append("Capacity can accommodate all servings")

        if not categories:
            score += 20
            reasons.append("Accepts all food categories")
        elif donation.get("category") in categories:
            score += 20
            reasons.append("Food category is accepted")

        hours_left = (as_utc(donation["expires_at"]) - now).total_seconds() / 3600
        if hours_left <= 0:
            continue
        if hours_left <= 6:
            score += 15
            reasons.append("Urgent pickup window")
        elif hours_left <= 24:
            score += 10
            reasons.append("Can be collected within the next day")
        else:
            score += 5
            reasons.append("Has a flexible pickup window")

        donation_status = donation.get("status", "Available")
        if donation_status == "Available":
            acceptance_status = "Available to accept"
        elif donation_status == "Accepted":
            acceptance_status = (
                "Accepted by this organization"
                if donation.get("accepted_by") == ngo["user_id"]
                else "Accepted by another organization"
            )
        else:
            acceptance_status = "No longer available"

        matches.append({
            "ngoId": ngo["user_id"],
            "organizationName": ngo["organization_name"],
            "contactPerson": ngo.get("contact_person", ""),
            "email": ngo.get("email", ""),
            "phone": ngo.get("phone", ""),
            "address": ngo.get("address", ""),
            "location": ngo.get("location", ""),
            "capacity": capacity,
            "score": round(score, 1),
            "reasons": reasons,
            "acceptanceStatus": acceptance_status,
        })
    return sorted(
        matches,
        key=lambda match: (-match["score"], match["organizationName"].casefold()),
    )


def donation_response(donation):
    result = serialize(donation)
    result["id"] = donation["_id"]
    result.pop("donor_id", None)
    result.pop("accepted_by", None)
    return result


@app.errorhandler(PyMongoError)
def handle_database_error(error):
    log_mongo_error("MongoDB request", error)
    return response_error(
        "The database is unavailable. Check MONGO_URI and ensure MongoDB is running.", 503
    )


@app.errorhandler(413)
def handle_large_upload(error):
    app.logger.warning("Request exceeded the upload limit: %s", error)
    return response_error("Request is too large. Food images must be smaller than 2 MB.", 413)


@app.get("/")
def home():
    return jsonify({"project": "FoodRescue AI", "message": "FoodRescue AI API is running."})


@app.get("/api/health")
def health():
    try:
        get_database()
    except PyMongoError as error:
        log_mongo_error("MongoDB health check", error)
        return jsonify({"status": "unavailable", "database": "unavailable"}), 503
    return jsonify({"status": "healthy", "database": "connected"})


@app.get("/api/public/stats")
def public_stats():
    db = get_database()
    completed = db.donations.find({"status": "Completed"}, {"servings": 1})
    return jsonify({
        "mealsDonated": sum(item.get("servings", 0) for item in completed),
        "donors": db.users.count_documents({"role": "donor"}),
        "ngoPartners": db.users.count_documents({"role": "ngo"}),
        "completedDonations": db.donations.count_documents({"status": "Completed"}),
    })


@app.post("/api/auth/register")
def register():
    payload = json_payload()
    try:
        user, ngo_profile, password = validate_registration(payload)
        user["password_hash"] = bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt())
        token = issue_token(user)
        db = get_database()
        db.users.insert_one(user)
        if ngo_profile:
            try:
                db.ngos.insert_one(ngo_profile)
            except PyMongoError:
                db.users.delete_one({"_id": user["_id"]})
                raise
        return jsonify({"token": token, "user": public_user(user)}), 201
    except ValueError as error:
        return response_error(str(error))
    except DuplicateKeyError:
        return response_error("An account with this email already exists.", 409)
    except RuntimeError as error:
        return response_error(str(error), 503)


@app.post("/api/auth/login")
def login():
    payload = json_payload()
    email = payload.get("email", "")
    password = payload.get("password", "")
    if not isinstance(email, str) or not EMAIL_PATTERN.fullmatch(email.strip().lower()):
        return response_error("Enter a valid email address.")
    if not isinstance(password, str) or not password or len(password.encode("utf-8")) > 72:
        return response_error("Password is required.")
    user = get_database().users.find_one({"email": email.strip().lower()})
    if not user or not bcrypt.checkpw(password.encode("utf-8"), user["password_hash"]):
        return response_error("Email or password is incorrect.", 401)
    try:
        token = issue_token(user)
    except RuntimeError as error:
        return response_error(str(error), 503)
    return jsonify({"token": token, "user": public_user(user)})


@app.get("/api/auth/me")
@require_auth()
def profile():
    return jsonify({"user": public_user(request.current_user)})


@app.get("/api/dashboard/stats")
@require_auth("donor", "ngo", "admin")
def dashboard_stats():
    user = request.current_user
    db = get_database()
    if user["role"] == "donor":
        donations = list(db.donations.find({"donor_id": user["_id"]}))
        return jsonify({
            "total": len(donations),
            "available": sum(item["status"] == "Available" for item in donations),
            "accepted": sum(item["status"] not in ("Available", "Completed") for item in donations),
            "completed": sum(item["status"] == "Completed" for item in donations),
            "servings": sum(item.get("servings", 0) for item in donations),
        })
    if user["role"] == "ngo":
        accepted = list(db.donations.find({"accepted_by": user["_id"]}))
        return jsonify({
            "available": db.donations.count_documents({
                "status": "Available", "expires_at": {"$gt": utc_now()}
            }),
            "accepted": sum(item["status"] != "Completed" for item in accepted),
            "completed": sum(item["status"] == "Completed" for item in accepted),
        })
    return jsonify({
        "users": db.users.count_documents({}),
        "donors": db.users.count_documents({"role": "donor"}),
        "ngos": db.users.count_documents({"role": "ngo"}),
        "donations": db.donations.count_documents({}),
        "completed": db.donations.count_documents({"status": "Completed"}),
    })


@app.get("/api/donations")
@require_auth("donor", "ngo", "admin")
def list_donations():
    user = request.current_user
    db = get_database()
    if user["role"] == "donor":
        query = {"donor_id": user["_id"]}
    elif user["role"] == "ngo":
        if request.args.get("mine") == "true":
            query = {"accepted_by": user["_id"]}
        else:
            query = {"status": "Available", "expires_at": {"$gt": utc_now()}}
            category = request.args.get("category")
            search = request.args.get("search", "").strip()
            if category and category in FOOD_CATEGORIES:
                query["category"] = category
            if search:
                safe_search = re.escape(search[:100])
                query["$or"] = [
                    {"food_name": {"$regex": safe_search, "$options": "i"}},
                    {"location": {"$regex": safe_search, "$options": "i"}},
                    {"description": {"$regex": safe_search, "$options": "i"}},
                ]
    else:
        query = {}
    donations = db.donations.find(query).sort("created_at", -1)
    return jsonify({"donations": [donation_response(item) for item in donations]})


@app.post("/api/donations")
@require_auth("donor")
def create_donation():
    payload = json_payload()
    try:
        fields = validate_donation(payload)
    except ValueError as error:
        return response_error(str(error))
    donation = {
        "_id": str(uuid.uuid4()),
        **fields,
        "donor_id": request.current_user["_id"],
        "donor_name": request.current_user.get("name", ""),
        "status": "Available",
        "accepted_by": None,
        "created_at": utc_now(),
        "updated_at": utc_now(),
    }
    get_database().donations.insert_one(donation)
    return jsonify({"donation": donation_response(donation)}), 201


@app.get("/api/donations/<donation_id>")
@require_auth("donor", "ngo", "admin")
def get_donation(donation_id):
    donation = get_database().donations.find_one({"_id": donation_id})
    if not donation:
        return response_error("Donation not found.", 404)
    user = request.current_user
    if user["role"] == "donor" and donation["donor_id"] != user["_id"]:
        return response_error("You cannot view this donation.", 403)
    if user["role"] == "ngo":
        is_available = (
            donation["status"] == "Available"
            and as_utc(donation["expires_at"]) > utc_now()
        )
        is_assigned = donation.get("accepted_by") == user["_id"]
        if not is_available and not is_assigned:
            return response_error("This donation is no longer available to your organization.", 403)
    return jsonify({"donation": donation_response(donation)})


@app.post("/api/donations/<donation_id>/accept")
@require_auth("ngo")
def accept_donation(donation_id):
    db = get_database()
    donation = db.donations.find_one_and_update(
        {
            "_id": donation_id,
            "status": "Available",
            "expires_at": {"$gt": utc_now()},
        },
        {
            "$set": {
                "status": "Accepted",
                "accepted_by": request.current_user["_id"],
                "accepted_by_name": request.current_user.get("name", ""),
                "updated_at": utc_now(),
            }
        },
        return_document=ReturnDocument.AFTER,
    )
    if not donation:
        return response_error(
            "This donation is no longer available or has expired. Refresh the list.", 409
        )
    return jsonify({"donation": donation_response(donation)})


@app.patch("/api/donations/<donation_id>/status")
@require_auth("ngo", "admin")
def update_donation_status(donation_id):
    payload = json_payload()
    next_status = payload.get("status")
    if next_status not in DONATION_STATUSES:
        return response_error("Choose a valid donation status.")
    user = request.current_user
    if user["role"] == "admin":
        current = get_database().donations.find_one({"_id": donation_id})
        if not current:
            return response_error("Donation not found.", 404)
        query = {"_id": donation_id, "status": current["status"]}
        permitted = STATUS_TRANSITIONS.get(current["status"])
    else:
        query = {"_id": donation_id, "accepted_by": user["_id"]}
        current = get_database().donations.find_one(query)
        if not current:
            return response_error("Donation not found or it is not assigned to you.", 404)
        permitted = STATUS_TRANSITIONS.get(current["status"])
        query["status"] = current["status"]
    if next_status != permitted:
        return response_error(
            f"Donation status must move to {permitted or 'a valid next step'}.", 409
        )
    donation = get_database().donations.find_one_and_update(
        query,
        {"$set": {"status": next_status, "updated_at": utc_now()}},
        return_document=ReturnDocument.AFTER,
    )
    if not donation:
        return response_error("Donation status changed. Refresh and try again.", 409)
    return jsonify({"donation": donation_response(donation)})


@app.get("/api/matching/<donation_id>")
@require_auth("donor", "admin")
def matching_recommendations(donation_id):
    db = get_database()
    donation = db.donations.find_one({"_id": donation_id})
    if not donation:
        return response_error("Donation not found.", 404)
    if request.current_user["role"] == "donor" and donation["donor_id"] != request.current_user["_id"]:
        return response_error("You cannot view matches for this donation.", 403)
    ngo_users = {
        user["_id"]: user
        for user in db.users.find(
            {"role": "ngo"},
            {"_id": 1, "name": 1, "email": 1, "phone": 1, "address": 1, "location": 1},
        )
    }
    profiles = []
    for profile in db.ngos.find({}):
        user_id = profile.get("user_id") or profile.get("_id")
        user = ngo_users.get(user_id)
        if not user:
            continue
        profiles.append({
            **profile,
            "user_id": user_id,
            "organization_name": profile.get("organization_name") or user.get("name", ""),
            "contact_person": profile.get("contact_person") or user.get("name", ""),
            "email": user.get("email", ""),
            "phone": user.get("phone", ""),
            "address": profile.get("address") or user.get("address", ""),
            "location": profile.get("location") or user.get("location", ""),
        })
    matches = rank_ngo_matches(donation, profiles)
    if matches:
        message = (
            "Eligible NGOs are ranked by location, capacity, food category, and pickup time."
        )
    elif as_utc(donation["expires_at"]) <= utc_now():
        message = "This donation has expired and cannot be accepted by an NGO."
    elif not ngo_users:
        message = "No active NGO partners are currently registered."
    elif not profiles:
        message = (
            "Active NGO accounts do not have a complete organization profile yet. "
            "Please ask an administrator to review them."
        )
    else:
        message = (
            "No registered NGO currently meets this donation's food-category and "
            "serving-capacity requirements."
        )
    return jsonify({
        "algorithm": "rule-based",
        "matches": matches,
        "message": message,
    })


@app.get("/api/admin/users")
@require_auth("admin")
def admin_users():
    users = get_database().users.find({}, {"password_hash": 0}).sort("created_at", -1)
    return jsonify({"users": [public_user(user) for user in users]})


@app.patch("/api/admin/users/<user_id>/role")
@require_auth("admin")
def admin_update_role(user_id):
    payload = json_payload()
    role = payload.get("role")
    if role not in ("donor", "ngo", "admin"):
        return response_error("Choose a valid role.")
    if user_id == request.current_user["_id"]:
        return response_error("You cannot change your own role.", 409)
    user = get_database().users.find_one_and_update(
        {"_id": user_id},
        {"$set": {"role": role}},
        return_document=ReturnDocument.AFTER,
        projection={"password_hash": 0},
    )
    if not user:
        return response_error("User not found.", 404)
    if role == "ngo":
        get_database().ngos.update_one(
            {"_id": user_id},
            {"$setOnInsert": {
                "_id": user_id,
                "user_id": user_id,
                "organization_name": user.get("name", "Community organization"),
                "contact_person": user.get("name", ""),
                "registration_details": "",
                "capacity": 100,
                "categories": [],
                "address": user.get("address", ""),
                "location": user.get("location", ""),
                "created_at": utc_now(),
            }},
            upsert=True,
        )
    else:
        get_database().ngos.delete_one({"_id": user_id})
    return jsonify({"user": public_user(user)})


@app.get("/api/admin/donations")
@require_auth("admin")
def admin_donations():
    donations = get_database().donations.find({}).sort("created_at", -1)
    return jsonify({"donations": [donation_response(item) for item in donations]})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.getenv("PORT", "5000")), debug=False)
