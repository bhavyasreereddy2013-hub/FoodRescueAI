import os
import unittest
from datetime import timedelta
from unittest.mock import MagicMock, patch

import bcrypt
from pymongo import ReturnDocument
from pymongo.errors import ConfigurationError, ServerSelectionTimeoutError

import app as app_module
from app import app, get_jwt_secret, rank_ngo_matches, utc_now


class FakeCursor(list):
    def sort(self, key, direction=1):
        self[:] = sorted(self, key=lambda item: item.get(key), reverse=direction < 0)
        return self


class FakeCollection:
    def __init__(self):
        self.documents = {}

    @staticmethod
    def matches(document, query):
        for key, expected in query.items():
            if key == "$or":
                if not any(FakeCollection.matches(document, option) for option in expected):
                    return False
                continue
            actual = document.get(key)
            if isinstance(expected, dict):
                if "$gt" in expected and not actual > expected["$gt"]:
                    return False
                if "$ne" in expected and actual == expected["$ne"]:
                    return False
            elif actual != expected:
                return False
        return True

    @staticmethod
    def project(document, projection):
        if not projection:
            return dict(document)
        included = {key for key, enabled in projection.items() if enabled}
        if included:
            return {
                key: value for key, value in document.items()
                if key in included or key == "_id"
            }
        return {
            key: value for key, value in document.items()
            if key not in projection
        }

    def insert_one(self, document):
        if document["_id"] in self.documents:
            raise ValueError("Duplicate id")
        if "email" in document and any(
            item.get("email") == document["email"] for item in self.documents.values()
        ):
            from pymongo.errors import DuplicateKeyError
            raise DuplicateKeyError("Duplicate email")
        self.documents[document["_id"]] = dict(document)

    def find_one(self, query, projection=None):
        for item in self.documents.values():
            if self.matches(item, query):
                return self.project(item, projection)
        return None

    def find(self, query=None, projection=None):
        query = query or {}
        return FakeCursor(
            self.project(item, projection)
            for item in self.documents.values()
            if self.matches(item, query)
        )

    def count_documents(self, query):
        return sum(self.matches(item, query) for item in self.documents.values())

    def find_one_and_update(self, query, update, return_document=None, projection=None):
        for item in self.documents.values():
            if self.matches(item, query):
                original = dict(item)
                item.update(update.get("$set", {}))
                item.update({
                    key: value for key, value in update.get("$setOnInsert", {}).items()
                    if key not in item
                })
                selected = item if return_document == ReturnDocument.AFTER else original
                return self.project(selected, projection)
        return None

    def update_one(self, query, update, upsert=False):
        existing = self.find_one(query)
        if existing:
            self.documents[existing["_id"]].update(update.get("$set", {}))
        elif upsert:
            document = dict(update.get("$setOnInsert", {}))
            self.documents[document["_id"]] = document

    def delete_one(self, query):
        existing = self.find_one(query)
        if existing:
            del self.documents[existing["_id"]]


class FakeDatabase:
    def __init__(self):
        self.users = FakeCollection()
        self.ngos = FakeCollection()
        self.donations = FakeCollection()


class MongoConfigurationTests(unittest.TestCase):
    def test_missing_uri_fails_without_falling_back_to_localhost(self):
        with patch.multiple(
            app_module,
            _mongo_client=None,
            _database=None,
            _indexes_ready=False,
        ):
            with patch.dict(os.environ, {"MONGO_URI": ""}):
                with patch.object(app_module, "MongoClient") as factory:
                    with self.assertRaisesRegex(ConfigurationError, "MONGO_URI"):
                        app_module.get_database()

        factory.assert_not_called()

    def test_database_name_is_explicit_and_connection_timeouts_are_configured(self):
        uri = "mongodb+srv://user:password@cluster.example/"
        client = MagicMock()
        database = MagicMock()
        client.__getitem__.return_value = database

        with patch.multiple(
            app_module,
            _mongo_client=None,
            _database=None,
            _indexes_ready=False,
        ):
            with patch.object(app_module, "MongoClient", return_value=client) as factory:
                with patch.dict(
                    os.environ,
                    {"MONGO_URI": uri, "MONGO_DB_NAME": "foodrescue_ai"},
                ):
                    self.assertIs(app_module.get_database(), database)

        factory.assert_called_once_with(
            uri,
            connectTimeoutMS=5000,
            serverSelectionTimeoutMS=5000,
            socketTimeoutMS=20000,
            tz_aware=True,
        )
        client.__getitem__.assert_called_once_with("foodrescue_ai")
        client.admin.command.assert_called_once_with("ping")


class FoodRescueApiTests(unittest.TestCase):
    def setUp(self):
        self.database = FakeDatabase()
        self.environment = patch.dict(
            os.environ, {"JWT_SECRET_KEY": "test-secret-value-that-is-at-least-32-bytes"}
        )
        self.environment.start()
        self.database_patch = patch("app.get_database", return_value=self.database)
        self.database_patch.start()
        self.client = app.test_client()

    def tearDown(self):
        self.database_patch.stop()
        self.environment.stop()

    def register_donor(self):
        response = self.client.post("/api/auth/register", json={
            "role": "donor",
            "name": "Asha Donor",
            "email": "asha@example.org",
            "phone": "+91 9876543210",
            "password": "secure-test-password",
            "address": "12 Green Lane",
            "location": "Pune",
        })
        self.assertEqual(response.status_code, 201)
        user = self.database.users.find_one({"email": "asha@example.org"})
        self.assertTrue(bcrypt.checkpw(
            b"secure-test-password", user["password_hash"]
        ))
        return response.get_json()["token"]

    def register_ngo(self, email, organization):
        response = self.client.post("/api/auth/register", json={
            "role": "ngo",
            "organizationName": organization,
            "contactPerson": "Community Lead",
            "email": email,
            "phone": "+91 9123456780",
            "password": "secure-test-password",
            "address": "20 Community Road",
            "location": "Pune",
            "capacity": 200,
            "categories": ["Prepared Meals"],
        })
        self.assertEqual(response.status_code, 201)
        return response.get_json()["token"]

    @staticmethod
    def auth(token):
        return {"Authorization": f"Bearer {token}"}

    def test_root_is_healthy_without_a_database_query(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["project"], "FoodRescue AI")

    def test_health_reports_database_readiness(self):
        healthy = self.client.get("/api/health")
        self.assertEqual(healthy.status_code, 200)
        self.assertEqual(healthy.get_json(), {
            "status": "healthy",
            "database": "connected",
        })

        with patch(
            "app.get_database",
            side_effect=ServerSelectionTimeoutError(
                "Could not connect to mongodb+srv://user:password@cluster.example/"
            ),
        ):
            with self.assertLogs("app", level="ERROR") as captured:
                unavailable = self.client.get("/api/health")

        self.assertEqual(unavailable.status_code, 503)
        self.assertEqual(unavailable.get_json(), {
            "status": "unavailable",
            "database": "unavailable",
        })
        self.assertIn("ServerSelectionTimeoutError", captured.output[0])
        self.assertIn("[REDACTED]@", captured.output[0])
        self.assertNotIn("password", captured.output[0])

    def test_jwt_secret_key_is_preferred_with_legacy_fallback(self):
        with patch.dict(
            os.environ,
            {
                "JWT_SECRET_KEY": "canonical-secret-value-that-is-at-least-32",
                "JWT_SECRET": "legacy-secret-value-that-is-at-least-32-bytes",
            },
        ):
            self.assertEqual(
                get_jwt_secret(),
                "canonical-secret-value-that-is-at-least-32",
            )

        with patch.dict(
            os.environ,
            {
                "JWT_SECRET_KEY": "",
                "JWT_SECRET": "legacy-secret-value-that-is-at-least-32-bytes",
            },
        ):
            self.assertEqual(
                get_jwt_secret(),
                "legacy-secret-value-that-is-at-least-32-bytes",
            )

    def create_donation(self, token):
        return self.client.post("/api/donations", headers=self.auth(token), json={
            "foodName": "Vegetable meals",
            "category": "Prepared Meals",
            "quantity": 25,
            "quantityUnit": "portions",
            "servings": 25,
            "preparationDate": (utc_now() - timedelta(hours=1)).isoformat(),
            "expiresAt": (utc_now() + timedelta(hours=4)).isoformat(),
            "pickupAddress": "12 Green Lane, Pune",
            "location": "Pune",
            "description": "Freshly prepared",
        })

    def test_registration_hashes_password_and_login_returns_role(self):
        token = self.register_donor()
        profile = self.client.get("/api/auth/me", headers=self.auth(token))
        self.assertEqual(profile.status_code, 200)
        self.assertEqual(profile.get_json()["user"]["role"], "donor")

        rejected = self.client.post("/api/auth/login", json={
            "email": "asha@example.org", "password": "wrong-password",
        })
        self.assertEqual(rejected.status_code, 401)

        accepted = self.client.post("/api/auth/login", json={
            "email": "asha@example.org", "password": "secure-test-password",
        })
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(accepted.get_json()["user"]["role"], "donor")

    def test_ngo_registration_persists_matching_and_contact_fields(self):
        response = self.client.post("/api/auth/register", json={
            "role": "ngo",
            "organizationName": "Pune Community Kitchen",
            "contactPerson": "Community Lead",
            "email": "kitchen@example.org",
            "phone": "+91 9123456780",
            "password": "secure-test-password",
            "address": "20 Community Road",
            "location": "Púne",
            "capacity": 200,
            "categories": ["Prepared Meals"],
            "latitude": 18.52,
            "longitude": 73.85,
        })
        self.assertEqual(response.status_code, 201)
        user = self.database.users.find_one({"email": "kitchen@example.org"})
        profile = self.database.ngos.find_one({"user_id": user["_id"]})
        self.assertEqual(user["role"], "ngo")
        self.assertEqual(profile["organization_name"], "Pune Community Kitchen")
        self.assertEqual(profile["contact_person"], "Community Lead")
        self.assertEqual(profile["address"], "20 Community Road")
        self.assertEqual(profile["location"], "Púne")
        self.assertEqual(profile["capacity"], 200)
        self.assertEqual(profile["categories"], ["Prepared Meals"])
        self.assertEqual(profile["latitude"], 18.52)
        self.assertEqual(profile["longitude"], 73.85)

    def test_acceptance_is_single_winner_and_statuses_cannot_be_skipped(self):
        donor_token = self.register_donor()
        first_ngo = self.register_ngo("first@example.org", "First NGO")
        second_ngo = self.register_ngo("second@example.org", "Second NGO")
        created = self.create_donation(donor_token)
        self.assertEqual(created.status_code, 201)
        donation_id = created.get_json()["donation"]["id"]

        forbidden = self.client.post(
            f"/api/donations/{donation_id}/accept", headers=self.auth(donor_token)
        )
        self.assertEqual(forbidden.status_code, 403)
        accepted = self.client.post(
            f"/api/donations/{donation_id}/accept", headers=self.auth(first_ngo)
        )
        self.assertEqual(accepted.status_code, 200)
        first_ngo_read = self.client.get(
            f"/api/donations/{donation_id}", headers=self.auth(first_ngo)
        )
        second_ngo_read = self.client.get(
            f"/api/donations/{donation_id}", headers=self.auth(second_ngo)
        )
        self.assertEqual(first_ngo_read.status_code, 200)
        self.assertEqual(second_ngo_read.status_code, 403)
        recommendations = self.client.get(
            f"/api/matching/{donation_id}", headers=self.auth(donor_token)
        ).get_json()["matches"]
        statuses = {match["organizationName"]: match["acceptanceStatus"] for match in recommendations}
        self.assertEqual(statuses["First NGO"], "Accepted by this organization")
        self.assertEqual(statuses["Second NGO"], "Accepted by another organization")
        conflict = self.client.post(
            f"/api/donations/{donation_id}/accept", headers=self.auth(second_ngo)
        )
        self.assertEqual(conflict.status_code, 409)

        skipped = self.client.patch(
            f"/api/donations/{donation_id}/status",
            headers=self.auth(first_ngo),
            json={"status": "Delivered"},
        )
        self.assertEqual(skipped.status_code, 409)
        picked_up = self.client.patch(
            f"/api/donations/{donation_id}/status",
            headers=self.auth(first_ngo),
            json={"status": "Picked Up"},
        )
        self.assertEqual(picked_up.status_code, 200)
        for status in ("Delivered", "Completed"):
            advanced = self.client.patch(
                f"/api/donations/{donation_id}/status",
                headers=self.auth(first_ngo),
                json={"status": status},
            )
            self.assertEqual(advanced.status_code, 200)

    def test_donation_validation_rejects_expired_food(self):
        donor_token = self.register_donor()
        response = self.client.post("/api/donations", headers=self.auth(donor_token), json={
            "foodName": "Expired meal",
            "category": "Prepared Meals",
            "quantity": 2,
            "servings": 2,
            "preparationDate": (utc_now() - timedelta(days=1)).isoformat(),
            "expiresAt": (utc_now() - timedelta(minutes=1)).isoformat(),
            "pickupAddress": "12 Green Lane",
            "location": "Pune",
        })
        self.assertEqual(response.status_code, 400)
        self.assertIn("Expiry time", response.get_json()["error"])

    def test_matching_prefers_nearby_capacity_and_category_fit(self):
        now = utc_now()
        donation = {
            "latitude": 18.52,
            "longitude": 73.85,
            "servings": 40,
            "category": "Prepared Meals",
            "location": "Pune",
            "expires_at": (now + timedelta(hours=3)).replace(tzinfo=None),
        }
        near_ngo = {
            "user_id": "near",
            "organization_name": "Nearby Kitchen",
            "latitude": 18.53,
            "longitude": 73.86,
            "capacity": 100,
            "categories": ["Prepared Meals"],
            "location": "Pune",
        }
        far_ngo = {
            **near_ngo,
            "user_id": "far",
            "organization_name": "Far Kitchen",
            "latitude": 19.08,
            "longitude": 72.88,
            "capacity": 10,
            "categories": ["Bakery"],
        }
        results = rank_ngo_matches(donation, [far_ngo, near_ngo], now)
        self.assertEqual(results[0]["ngoId"], "near")
        self.assertGreater(results[0]["score"], 99)
        self.assertIn("Food category is accepted", results[0]["reasons"])

    def test_matching_fuzzy_locations_and_falls_back_to_all_eligible_ngos(self):
        donor_token = self.register_donor()
        created = self.create_donation(donor_token)
        self.assertEqual(created.status_code, 201)
        donation_id = created.get_json()["donation"]["id"]

        eligible_locations = ["PUNE", "Púne", "Mumbai", "Nagpur", "Delhi", "Jaipur", "Kochi"]
        for index, location in enumerate(eligible_locations):
            self.register_ngo(f"match-{index}@example.org", f"Kitchen {index}")
            user = self.database.users.find_one({"email": f"match-{index}@example.org"})
            self.database.ngos.documents[user["_id"]]["location"] = location

        self.register_ngo("category@example.org", "Bakery Only")
        category_user = self.database.users.find_one({"email": "category@example.org"})
        self.database.ngos.documents[category_user["_id"]]["categories"] = ["Bakery"]

        self.register_ngo("capacity@example.org", "Small Capacity")
        capacity_user = self.database.users.find_one({"email": "capacity@example.org"})
        self.database.ngos.documents[capacity_user["_id"]]["capacity"] = 10

        inactive_user = {"_id": "inactive-donor", "role": "donor"}
        self.database.users.insert_one(inactive_user)
        self.database.ngos.insert_one({
            "_id": "inactive-profile",
            "user_id": inactive_user["_id"],
            "organization_name": "Inactive NGO Profile",
            "contact_person": "Inactive Contact",
            "capacity": 200,
            "categories": [],
            "address": "Inactive address",
            "location": "Pune",
        })

        response = self.client.get(
            f"/api/matching/{donation_id}", headers=self.auth(donor_token)
        )
        self.assertEqual(response.status_code, 200)
        result = response.get_json()
        matches = result["matches"]
        self.assertEqual(len(matches), len(eligible_locations))
        self.assertNotIn("Inactive NGO Profile", [item["organizationName"] for item in matches])
        self.assertNotIn("Bakery Only", [item["organizationName"] for item in matches])
        self.assertNotIn("Small Capacity", [item["organizationName"] for item in matches])
        self.assertEqual(
            {item["location"] for item in matches[:2]}, {"PUNE", "Púne"}
        )
        self.assertEqual(matches[0]["acceptanceStatus"], "Available to accept")
        self.assertEqual(matches[0]["contactPerson"], "Community Lead")
        self.assertEqual(matches[0]["email"], "match-0@example.org")
        self.assertEqual(matches[0]["phone"], "+91 9123456780")
        self.assertEqual(matches[0]["address"], "20 Community Road")

    def test_matching_empty_messages_distinguish_missing_eligibility_and_expiry(self):
        donor_token = self.register_donor()
        created = self.create_donation(donor_token)
        donation_id = created.get_json()["donation"]["id"]

        no_ngo = self.client.get(
            f"/api/matching/{donation_id}", headers=self.auth(donor_token)
        ).get_json()
        self.assertEqual(no_ngo["matches"], [])
        self.assertIn("No active NGO partners", no_ngo["message"])

        self.register_ngo("ineligible@example.org", "Bakery Only")
        ngo_user = self.database.users.find_one({"email": "ineligible@example.org"})
        self.database.ngos.documents[ngo_user["_id"]]["categories"] = ["Bakery"]
        ineligible = self.client.get(
            f"/api/matching/{donation_id}", headers=self.auth(donor_token)
        ).get_json()
        self.assertEqual(ineligible["matches"], [])
        self.assertIn("food-category and serving-capacity", ineligible["message"])

        self.database.donations.documents[donation_id]["expires_at"] = (
            utc_now() - timedelta(minutes=1)
        )
        expired = self.client.get(
            f"/api/matching/{donation_id}", headers=self.auth(donor_token)
        ).get_json()
        self.assertEqual(expired["matches"], [])
        self.assertIn("donation has expired", expired["message"])


if __name__ == "__main__":
    unittest.main()
