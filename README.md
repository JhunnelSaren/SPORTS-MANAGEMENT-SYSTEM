# Sports Management System

A complete, production-ready multi-sport tournament, scheduling, live scoring, standings, and operations platform built with **Semantic HTML5 / CSS3 / Vanilla ES6+ JavaScript**, **Python FastAPI + Pydantic**, and **Supabase (PostgreSQL, Auth, RLS, Storage)**.

---

## Key Features

- **4 Universal Sport Rule Models (27+ Pre-Seeded Sports + Dynamic Admin Builder)**:
  1. **Team & Ball / Net (`points`, `sets`)**: Basketball, 3x3 Basketball, Volleyball, Beach Volleyball, Football, Futsal, Sepak Takraw, Softball, Baseball
  2. **Individual & Dual Racket / Combat (`sets`, `rounds`)**: Badminton (Singles/Doubles/Mixed), Table Tennis, Lawn Tennis, Arnis, Taekwondo, Karate, Boxing
  3. **Timed, Measured & Race (`time_asc`, `distance_desc`)**: Track & Field (Sprints, Relays, Jumps & Throws), Swimming, Cycling
  4. **Mind, Judged & Esports (`match_points`, `judged_score`)**: Chess (`1 / 0.5 / 0`), Dancesport, Cheerleading, Esports (MLBB, Valorant, Dota 2)
- **Role-Based Access Control (RBAC)**: `admin`, `coach`, `scorekeeper`, and `athlete` backed by `profiles`, PostgreSQL Row Level Security (RLS), and FastAPI Bearer JWT verification.
- **Teams & Rosters**: Enforce `min_players` / `max_players` bounds, medical clearance & eligibility checks, and prevent duplicate active registrations per athlete in the same tournament and sport.
- **Scheduling, Conflict Detection & Generators**: Venue & team double-booking validation plus automated **Round-Robin**, **Single-Elimination Bracket** (with BYEs & auto-advancement), and **Multi-Lane Heat** generators.
- **Dynamic Live Scoring**: Adapts input UI to each sport's `scoring_type`, persists detailed breakdowns to PostgreSQL `JSONB` (`score_details`), and auto-ranks races/heats & winners.
- **Automated Standings, Equipment Inventory, Announcements & CSV Exports**: Real-time standings/medal tables, gear check-out/check-in audit logs, pinned role-targeted bulletins, and downloadable CSV reports.

---

## Project Structure

```text
SPORTS MANAGEMENT SYSTEM/
├── .env.example
├── .gitignore
├── README.md
├── database/
│   └── schema.sql                # PostgreSQL tables, indexes, RLS, Storage & seed data
├── backend/
│   ├── __init__.py
│   ├── database.py               # Supabase client initialization
│   ├── main.py                   # FastAPI REST API + RBAC + CSV exports
│   ├── models.py                 # Pydantic v2 schemas
│   ├── requirements.txt
│   ├── services/
│   │   ├── __init__.py
│   │   ├── scheduler.py          # Conflict checker, Round-Robin, Bracket & Heat engines
│   │   └── scoring_engine.py     # Dynamic score validator & standings calculator
│   └── tests/
│       └── test_system.py        # Unit & FastAPI endpoint test suite
└── frontend/
    ├── index.html                # Login / Register & Role-based Auth Switcher
    ├── dashboard.html            # SPA shell with 11 operational modules
    ├── css/styles.css            # Responsive light/dark theme, tables & dialogs
    └── js/
        ├── config.js             # Supabase URL, Anon Key & FastAPI URL
        ├── auth.js               # Supabase Auth session & RBAC helpers
        ├── api.js                # FastAPI & Supabase Storage wrappers
        └── app.js                # Dynamic UI & sport scoring renderers
```

---

## Setup & Execution Guide

### 1. Configure Supabase Database & Storage
1. Open your Supabase project (**SPORTS MANAGEMENT SYSTEM**) in the Supabase Dashboard.
2. Go to **SQL Editor** -> **New query**, paste the full contents of `database/schema.sql`, and click **Run**.
   - This creates all tables, triggers, RLS policies, the `sports-media` Storage bucket, all 27+ pre-seeded sports, and realistic sample data.
3. Go to **Project Settings -> API** and copy:
   - **Project URL** (`SUPABASE_URL`)
   - **anon public** key (`SUPABASE_ANON_KEY`)
   - **service_role** secret key (`SUPABASE_SERVICE_ROLE_KEY`)

> **Production Note on Sign-up Roles:** `handle_new_user()` in `database/schema.sql` accepts `('admin', 'coach', 'scorekeeper', 'athlete')` from signup metadata so you can test all 4 portals immediately. For locked-down public registration in production, update `handle_new_user()` to default self-registrations to `'athlete'` and assign staff roles via an Admin account.

### 2. Configure Environment Variables & Frontend Config
1. Create `.env` from `.env.example`:
   ```powershell
   Copy-Item .env.example .env
   ```
   Fill in `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
2. Update `frontend/js/config.js` with your `SUPABASE_URL` and `SUPABASE_ANON_KEY` (or click the **Keys** button on `frontend/index.html` to save them in browser storage during testing).

### 3. Start the Python FastAPI Backend
Using `uv` (recommended) or `python`:
```powershell
uv venv .venv --python 3.13
uv pip install --python .venv\Scripts\python.exe -r backend\requirements.txt
.venv\Scripts\python.exe -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```
If Windows Smart App Control blocks `.venv\Scripts\python.exe` (`os error 4551`), install dependencies into `.pylibs` and run directly with the signed `uv` Python interpreter:
```powershell
$PY = "$env:APPDATA\uv\python\cpython-3.13.17-windows-x86_64-none\python.exe"
uv pip install --python $PY --target .pylibs -r backend\requirements.txt
$env:PYTHONPATH = "$(Get-Location)\.pylibs;$(Get-Location)"
& $PY -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```
API documentation (Swagger UI) will be available at `http://127.0.0.1:8000/docs`.

### 4. Launch the Frontend
Open a second terminal in the project root and serve `frontend/`:
```powershell
& $PY -m http.server 5500 --directory frontend
```
Then open `http://127.0.0.1:5500/index.html` in your browser.

### 5. Run Automated Tests
```powershell
uv pip install --python $PY --target .pylibs pytest httpx
$env:PYTHONPATH = "$(Get-Location)\.pylibs;$(Get-Location)"
& $PY -m pytest backend\tests\test_system.py -v
```
