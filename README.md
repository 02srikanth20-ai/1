# SPACE ESCAPE

A 3D space survival game. Fly a ship through an endless debris field, grab coins and power-ups, and survive as the pace rises every 20 seconds. Scores are saved to a FastAPI + PostgreSQL backend with accounts, a global leaderboard, player stats and server-side score validation.

```
space-escape/
├── render.yaml            ← Render Blueprint (database + API + static site). Must be in the repo root.
├── backend/
│   ├── main.py            FastAPI app and all endpoints
│   ├── database.py        SQLAlchemy engine / session
│   ├── models.py          Player, GameScore tables
│   ├── schemas.py         Request/response validation
│   ├── requirements.txt
│   ├── render.yaml        copy of the root file (kept to match the requested layout)
│   ├── Dockerfile
│   └── .env.example
├── frontend/
│   ├── index.html  style.css
│   ├── game.js            game loop, screens, input, audio, API client
│   ├── spaceship.js       ship model, movement, engines, shield
│   ├── obstacles.js       asteroids, mines, lasers, enemies, meteors, coins, power-ups
│   ├── effects.js         particles, stars, nebulae, planets, shooting stars
│   ├── config.js          API address (edit this for local/prod)
│   └── generate-config.sh writes config.js from an env var during the Render build
└── README.md
```

Three.js is loaded from the cdnjs CDN, so there is nothing to build for the frontend.

---

## 1. Run it locally (VS Code)

### Prerequisites
- [Python 3.10+](https://www.python.org/downloads/) (3.12 recommended)
- [PostgreSQL 14+](https://www.postgresql.org/download/) **or** Docker
- [VS Code](https://code.visualstudio.com/) with the *Python* and *Live Server* extensions (Live Server is optional)

Open the `space-escape` folder in VS Code (**File → Open Folder**) and use **Terminal → New Terminal**.

### Step 1 – Create the PostgreSQL database

**Option A: PostgreSQL installed on your machine**
```bash
psql -U postgres
```
```sql
CREATE DATABASE space_escape;
\q
```
(On Windows, open "SQL Shell (psql)" from the Start menu if `psql` isn't on your PATH.)

**Option B: Docker**
```bash
docker run --name space-escape-db -e POSTGRES_PASSWORD=password -e POSTGRES_DB=space_escape -p 5432:5432 -d postgres:16
```

The tables are created automatically the first time the API starts.

### Step 2 – Start the backend
```bash
cd backend

# create and activate a virtual environment
python -m venv .venv
source .venv/bin/activate          # macOS / Linux
.venv\Scripts\activate             # Windows (PowerShell / cmd)

pip install -r requirements.txt

cp .env.example .env               # Windows: copy .env.example .env
```
Edit `backend/.env`: set `DATABASE_URL` to match your database (for the Docker command above it is already right) and set `SECRET_KEY` to a random string:
```bash
python -c "import secrets; print(secrets.token_urlsafe(48))"
```
Start the server:
```bash
uvicorn main:app --reload --port 8000
```
Check it: open <http://localhost:8000/health> (should say `"status":"ok"`) and <http://localhost:8000/docs> (interactive API docs).

> If `DATABASE_URL` is left empty, the API falls back to a local SQLite file. That's only for a quick trial; use PostgreSQL for real use.

### Step 3 – Start the frontend
`frontend/config.js` already points to `http://localhost:8000`. Serve the folder with either:

- **VS Code Live Server:** right-click `frontend/index.html` → *Open with Live Server* (runs on port 5500), or
- **Python:** in a second terminal
  ```bash
  cd frontend
  python -m http.server 5500
  ```
  then open <http://localhost:5500>.

The default `ALLOWED_ORIGINS` in `.env.example` allows ports 5500 and 8080 on `localhost` and `127.0.0.1`. If you use a different port, add it to `ALLOWED_ORIGINS` and restart the API.

The green dot at the top left of the home screen means the game can reach the backend.

---

## 2. Test that every API works

With the backend running (use `https://YOUR-API.onrender.com` instead of `http://localhost:8000` to test production):

```bash
API=http://localhost:8000

# health
curl $API/health

# register (returns a token)
curl -X POST $API/api/register -H "Content-Type: application/json" \
  -d '{"username":"pilot_one","password":"secret123"}'

# login
curl -X POST $API/api/login -H "Content-Type: application/json" \
  -d '{"username":"pilot_one","password":"secret123"}'

# submit a score (paste the token from the response above)
TOKEN="paste-token-here"
curl -X POST $API/api/scores -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"score":900,"distance":1500.5,"coins":10,"obstacles_avoided":12,"level":3,"duration":45}'

# a cheating attempt must be rejected with HTTP 422
curl -i -X POST $API/api/scores -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"score":4000000,"distance":1,"coins":0,"obstacles_avoided":0,"level":1,"duration":10}'

# read endpoints (replace 1 with your player id)
curl $API/api/leaderboard
curl $API/api/player/1
curl $API/api/scores/1
curl $API/api/stats
```
On Windows PowerShell, the easiest route is the interactive page at **`/docs`**: click *Authorize* after logging in, then try each endpoint.

**Manual game test checklist:** Play now → steer with arrows/WASD → Space boosts → collect coins and power-ups → crash → Game over shows score, distance and personal best → sign in/create account → "Score saved" → Leaderboard lists you → refresh the page and confirm you are still signed in.

---

## 3. API reference

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/register` | – | Create a player. Body `{username, password}` → `{token, player}` |
| POST | `/api/login` | – | Sign in. Same body and response |
| POST | `/api/scores` | Bearer | Submit a finished run → `{score, is_personal_best, personal_best, rank}` |
| GET | `/api/scores/{player_id}?limit=&offset=` | – | A player's game history (newest first) |
| GET | `/api/leaderboard?limit=20` | – | Top players by personal best |
| GET | `/api/player/{player_id}` | – | Profile, rank and lifetime stats |
| GET | `/api/stats` | – | Global statistics |
| GET | `/health` | – | Health check (also verifies the database) |

Errors are returned as `{"detail": "..."}` with the usual status codes (401 not signed in, 404 not found, 409 username taken, 422 invalid or rejected, 429 too many attempts).

### How scores are validated
The browser can never be fully trusted, so `POST /api/scores` rejects a run unless all of these hold:
- Every field is within range and has the right type (extra fields are refused).
- The score is no higher than the game rules allow for that duration, coin count and obstacles avoided (at most 70 points per second, plus 100 per coin and 50 per obstacle).
- Distance, coins, obstacles avoided and level are each plausible for the run length.
- The run is no longer than the real time that has passed since the player's previous submission (or since the account was created).

No client-side-only game can be made perfectly cheat-proof. For a stricter setup you would replay inputs on the server.

---

## 4. Deploy to Render

You need a free [Render](https://render.com) account and the project in a Git repository (GitHub/GitLab).

```bash
cd space-escape
git init && git add . && git commit -m "Space Escape"
# create an empty repo on GitHub, then:
git remote add origin https://github.com/YOU/space-escape.git
git push -u origin main
```

### Option A – One-click Blueprint (recommended)
1. In Render: **New + → Blueprint**, pick your repository. Render reads `render.yaml` in the repo root and proposes a PostgreSQL database, the API (`space-escape-api`) and the static site (`space-escape-web`).
2. It asks for two values. Enter the URLs you expect (Render uses the service name, so they are normally these; if a name is already taken Render adds a suffix, and you fix the values in step 4):
   - `ALLOWED_ORIGINS` = `https://space-escape-web.onrender.com`
   - `API_BASE_URL` = `https://space-escape-api.onrender.com`
3. Click **Apply** and wait for all three to go live.
4. Open each service in the dashboard, copy its real URL, and make sure the two variables above match them exactly (no trailing slash). Changing an environment variable triggers a redeploy. For the static site use **Manual Deploy → Clear build cache & deploy** so `config.js` is regenerated.

### Option B – Manual setup
**1. Database:** *New + → PostgreSQL*, name `space-escape-db`, then copy the **Internal Database URL** from its page.

**2. Backend:** *New + → Web Service*, connect the repo, then:

| Field | Value |
|---|---|
| Root Directory | `backend` |
| Runtime | Python 3 |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `uvicorn main:app --host 0.0.0.0 --port $PORT` |
| Health Check Path | `/health` |

Environment variables: `DATABASE_URL` (the Internal Database URL), `SECRET_KEY` (a long random string), `ALLOWED_ORIGINS` (your frontend URL, filled in after step 3), `PYTHON_VERSION` = `3.12.7`.
(Prefer containers? Choose *Docker* as the runtime instead and set Root Directory to `backend`; the included `Dockerfile` is used.)

**3. Frontend:** *New + → Static Site*, connect the repo, then:

| Field | Value |
|---|---|
| Root Directory | `frontend` |
| Build Command | `sh generate-config.sh` |
| Publish Directory | `.` |

Environment variable: `API_BASE_URL` = your backend URL, e.g. `https://space-escape-api.onrender.com`.

**4. Connect them:** go back to the backend service → *Environment* → set `ALLOWED_ORIGINS` to the static site's URL (e.g. `https://space-escape-web.onrender.com`, no trailing slash). You can list several origins separated by commas. Save, and the API redeploys.

**5. Verify:** open `https://YOUR-API.onrender.com/health`, then open the frontend URL. The home screen should show "Server online". Run the curl tests above against the production URL.

### Good to know on the free plan
- A free web service sleeps after ~15 minutes without traffic, so the first request can take up to a minute. The game shows "Server is waking up" while it waits.
- Free PostgreSQL databases on Render expire after 30 days. Upgrade the plan or export your data before then if you want to keep scores.
- To use a custom domain, add it to the static site and add that origin to `ALLOWED_ORIGINS`.

### Pointing the frontend somewhere else
`frontend/config.js` holds one setting, `API_BASE_URL`. Locally you edit the file; on Render it is overwritten at build time from the `API_BASE_URL` environment variable.

---

## 5. Troubleshooting

| Symptom | Fix |
|---|---|
| Red dot / "Server offline" | Backend isn't running, or `API_BASE_URL` in `config.js` is wrong. Open `<API>/health` in the browser. |
| Browser console shows a CORS error | Add the exact frontend origin (scheme + host + port, no trailing slash) to `ALLOWED_ORIGINS` and restart the API. |
| `password authentication failed` / `connection refused` | Check `DATABASE_URL` in `.env`, and that PostgreSQL is running on port 5432. |
| Score isn't saved: "Score rejected" | The run failed validation, usually because the device clock or the game code was modified. |
| Black screen or "3D graphics aren't available" | Enable hardware acceleration in your browser, or try another browser. |
| Game stutters on a phone | Settings → Graphics → Low. |

## 6. Game rules (for tuning)
Speed starts at 30 units/s and rises by 3 per level (cap 80); a level lasts 20 seconds. Score = 10/s survived + 0.1 per metre + 50 per coin + 25 per obstacle passed (all doubled by Double score). Health is 100; asteroids deal 25, mines 35, lasers 30, enemy ships 30, meteors 15, bullets 15. If you change these numbers in `game.js` / `obstacles.js`, update the limits at the top of the validation section in `backend/main.py` to match.
