# FoodRescue AI

FoodRescue AI connects food donors with local NGOs so safe surplus food can be collected and shared. The existing React/Vite frontend and Flask backend have been continued in place; MongoDB stores accounts, NGO profiles, and donations.

## What is included

- Responsive landing page with live impact totals, registration, and sign-in.
- Donor accounts, donation creation, image upload (PNG/JPEG/WebP, 2 MB maximum), history, and NGO recommendations.
- NGO accounts, searchable available listings, atomic donation acceptance, and pickup/delivery status tracking.
- Admin-only user and donation management.
- Password hashing with bcrypt, signed 12-hour JWTs, role checks, input validation, and server-side donation status transitions.
- Rule-based NGO recommendations include all active, eligible organizations, prioritizing coordinates or normalized/fuzzy city matches. Eligibility checks accepted food category and meal capacity; recommendations also consider remaining pickup time and include NGO contact details and current donation acceptance status. **No external AI service is configured or claimed.**

## Requirements

- Python 3.10 or later.
- Node.js 20.19 or later.
- A running MongoDB server, local or hosted. The backend uses the existing Flask project rather than introducing a second Node backend.

## Local setup (Windows PowerShell)

1. Install and start MongoDB Community Server locally, or set `MONGO_URI` to your own MongoDB connection string.
2. From the repository root, create the environment file and generate a private JWT secret:

   ```powershell
   Copy-Item .env.example .env
   python -c "import secrets; print(secrets.token_urlsafe(48))"
   ```

   Put the generated value in `.env` as `JWT_SECRET=...`. Keep `.env` private and never commit it. The example intentionally contains no secret.
3. Install backend dependencies and start the API from the repository root:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r backend\requirements.txt
   python backend\app.py
   ```

   The API listens on `http://127.0.0.1:5000`. Check `http://127.0.0.1:5000/api/health`; a healthy response reports `"database": "connected"`.
4. In a second terminal, install frontend dependencies and start Vite:

   ```powershell
   Set-Location frontend
   npm ci
   npm run dev
   ```

   Open the local URL printed by Vite (normally `http://localhost:5173`). Vite proxies `/api` requests to the Flask API. For a separately hosted API, set `VITE_API_URL` and `CORS_ORIGINS` appropriately.

## Zero-cost deployment (Render Free and MongoDB Atlas Free)

The backend is a WSGI application exposed as `app` in `backend/app.py`. Render runs it with Gunicorn and binds to Render's assigned `PORT`; the built-in Flask server is only for local development. The root `render.yaml` defines both public Render services; it does not provision a database or any paid resources.

### Flask API on Render

The Blueprint explicitly sets the Python web service to `plan: free`, uses `backend` as its root directory, installs `backend/requirements.txt`, starts Gunicorn, and checks `/api/health`. Its public origin is `https://foodrescue-ai-api.onrender.com`.

The Blueprint generates `JWT_SECRET` and prompts for `MONGO_URI`; keep the Atlas connection string in Render only. `CORS_ORIGINS` is set to the frontend's exact Render origin. Do not choose or upgrade to a paid instance. Free services can spin down when idle and have provider-imposed usage limits, so expect cold starts and no production uptime guarantee.

### React frontend on Render

The Blueprint builds the static site from `frontend` using `npm ci && npm run build`, publishes `dist`, and rewrites client-side routes to `/index.html`. Its `VITE_API_URL` points to the Flask API origin; this public URL is not a secret. The Render static site plan is free.

Use an Atlas Free (M0) cluster, if available for your account and region. Configure Atlas network access for the Render service's outbound IP addresses; do not allow all IPs as a shortcut. Free cluster storage and performance are limited. Do not put Atlas credentials in a `VITE_` variable or in frontend configuration.

This setup uses only Render's free service tiers and Atlas Free, and does not add a card or enable paid services. Free-tier eligibility, limits, and terms are controlled by each provider and can change. If Render or Atlas asks for payment details or offers a paid upgrade during setup, stop rather than continuing; deployment is not guaranteed to be available without payment for every account or region.

Only the local Vite development server proxies `/api` to `127.0.0.1:5000`; deployed frontend requests use `VITE_API_URL`. MongoDB and JWT secrets are read only by the backend. If Render assigns different public origins, update `CORS_ORIGINS` and `VITE_API_URL` to the exact deployed origins before using the app.

## First-use walkthrough

1. Register a **Food Donor** account and an **NGO** account. NGO capacity and accepted categories feed the recommendation rules.
2. Sign in as the donor, post a donation with its quantity, servings, pickup details, preparation time, and expiry.
3. See the rule-based NGO recommendations from the donation history.
4. Sign in as the NGO, search available listings, accept one, then advance it through **Picked Up**, **Delivered**, and **Completed**.
5. The public home page totals and the donor/NGO dashboards use persisted database records.

Passwords must be at least 10 characters and no more than 72 UTF-8 bytes. JWTs are kept in browser `sessionStorage` and expire after 12 hours. Authentication requires a `JWT_SECRET` of at least 32 characters.

## Administrator access

Admin registration is intentionally disabled. Register an account first, then promote it directly in the database using an administrator-controlled MongoDB shell:

```javascript
use foodrescue_ai
db.users.updateOne(
  { email: "your-admin@example.com" },
  { $set: { role: "admin" } }
)
```

Sign out and back in so the frontend loads the updated role. Admin routes require the server-side account role; the role cannot be set through public registration.

## API overview

| Method | Path | Access |
| --- | --- | --- |
| `GET` | `/api/health`, `/api/public/stats` | Public |
| `POST` | `/api/auth/register`, `/api/auth/login` | Public |
| `GET` | `/api/auth/me`, `/api/dashboard/stats` | Signed in |
| `GET`, `POST` | `/api/donations` | Donor / NGO / admin for reads; donor for create |
| `GET` | `/api/donations/<id>` | Owner donor, NGO (available or assigned donations), or admin |
| `POST` | `/api/donations/<id>/accept` | NGO |
| `PATCH` | `/api/donations/<id>/status` | Assigned NGO or admin |
| `GET` | `/api/matching/<id>` | Owning donor or admin |
| `GET` | `/api/admin/users`, `/api/admin/donations` | Admin |
| `PATCH` | `/api/admin/users/<id>/role` | Admin |

Donation acceptance uses a single conditional MongoDB update, so simultaneous NGO requests cannot both claim the same available donation. NGOs can view currently available or assigned donations, while donors can only view their own. Status updates must follow the configured lifecycle.

## Verification

From the repository root:

```powershell
python -m unittest discover -s backend -p "test_*.py"
Set-Location frontend
npm run lint
npm run build
```
