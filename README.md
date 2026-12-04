# Sports Management System

A complete, modular, production-ready multi-sport tournament, scheduling, live scoring, standings, and operations platform built with **Semantic HTML5 / CSS3 / Modular Vanilla ES6+ JavaScript**, **Python FastAPI + Pydantic**, and **Supabase (PostgreSQL, Auth, RLS, Storage)**.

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

## Modular Project Structure

```text
SPORTS MANAGEMENT SYSTEM/
├── .env.example
├── .gitignore
├── package.json                      # Root scripts: `npm run dev`, `npm test`
├── README.md
├── database/
│   └── schema.sql                    # PostgreSQL tables, RLS policies, Storage & seed data
├── scripts/
│   ├── dev.mjs                       # Runs server + client concurrently with prefixed logs
│   └── test.mjs                      # Auto-detects Python & runs pytest suite
├── server/                           # Modular FastAPI Backend (`cd server && npm run dev`)
│   ├── package.json
│   ├── dev.mjs
│   ├── __init__.py
│   ├── main.py                       # FastAPI entrypoint, CORS & router assembly
│   ├── database.py                   # Supabase client & PostgREST/Auth compat wrapper
│   ├── dependencies.py               # Shared auth, RBAC & DB query helpers
│   ├── models.py                     # Pydantic v2 schemas
│   ├── requirements.txt
│   ├── routers/                      # One router module per domain
│   │   ├── announcements.py
│   │   ├── athletes.py
│   │   ├── auth.py
│   │   ├── equipment.py
│   │   ├── matches.py
│   │   ├── reports.py
│   │   ├── scoring.py
│   │   ├── sports.py
│   │   ├── standings.py
│   │   ├── tabulation.py             # School Palaro Major/Minor/Swimming point matrix API
│   │   ├── teams.py
│   │   └── venues.py
│   ├── services/
│   │   ├── scheduler.py              # Conflict checker, Round-Robin, Bracket & Heat engines
│   │   └── scoring_engine.py         # Dynamic score validator & standings calculator
│   └── tests/
│       └── test_system.py            # Unit & FastAPI integration tests
└── client/                           # 1 HTML File per Module (`cd client && npm run dev`)
    ├── package.json
    ├── dev.mjs                       # Zero-dependency static dev server (`127.0.0.1:5500`)
    ├── index.html                    # Smart entry router -> login.html or dashboard.html
    ├── login.html                    # Dedicated Sign In & 1-click Demo launcher
    ├── register.html                 # Dedicated Account Registration page
    ├── dashboard.html                # Beginner-friendly Home Overview & Quick Actions
    ├── tabulation.html               # School Palaro Overall Points Matrix (Major/Minor/Swim)
    ├── scoring.html                  # Live Scoreboard Entry
    ├── schedule.html                 # Game Schedule, Bracket Tree & Heat Lanes
    ├── standings.html                # Single-Sport Standings & Medal Leaderboards
    ├── teams.html                    # Teams, School Houses & Rosters
    ├── athletes.html                 # Players & Medical Clearance
    ├── sports.html                   # Sports Catalog & Palaro Point Tiers
    ├── venues.html                   # Venues & Courts
    ├── equipment.html                # Equipment Inventory & Borrowing Logs
    ├── announcements.html            # Tournament Announcements
    ├── reports.html                  # Download CSV Reports (Tabulation, Standings, Schedule)
    ├── css/
    │   └── styles.css                # Responsive light/dark theme, tables & dialogs
    └── js/
        ├── config.js                 # Supabase URL, Anon Key & FastAPI base URL
        ├── auth.js                   # Supabase Auth session & RBAC helpers
        ├── demo-palaro.js            # Demo data for Palaro 2026 Major/Minor/Swim matrix
        ├── api.js                    # FastAPI & Supabase Storage wrappers
        ├── state.js                  # Shared reactive store & lookup selectors
        ├── ui.js                     # XSS-safe helpers, modals, toasts & match rows
        ├── shell.js                  # Shared navigation links & page chrome controller
        ├── pages/                    # Auth page scripts (login.js, register.js, auth-shared.js)
        └── modules/                  # One ES6 module per feature HTML page
```

---

## Quick Start Commands

### Option A — Run Everything Together (Recommended)
From the project root:
```powershell
npm run dev
```
This launches both the FastAPI server (`http://127.0.0.1:8000`) and the frontend client (`http://127.0.0.1:5500`) concurrently in one terminal.

### Option B — Run Server and Client Separately
Terminal 1 (Backend API):
```powershell
cd server
npm run dev
```
Terminal 2 (Frontend Client):
```powershell
cd client
npm run dev
```
Then open **`http://127.0.0.1:5500/index.html`** in your browser.
API Swagger docs are at **`http://127.0.0.1:8000/docs`**.

### Run Automated Tests
From root (or inside `server/`):
```powershell
npm test
```

---

## Supabase Database & Environment Setup

1. Open your Supabase project (**SPORTS MANAGEMENT SYSTEM**) in the Supabase Dashboard.
2. Go to **SQL Editor** -> **New query**, paste `database/schema.sql`, and run it to create all tables, `private` triggers, RLS policies, the `sports-media` Storage bucket, 27+ pre-seeded sports, and sample tournament data.
3. Copy `.env.example` to `.env` in the project root and set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and optionally `SUPABASE_SERVICE_ROLE_KEY`.
4. Ensure `client/js/config.js` points to your Supabase Project URL and Anon Key (or use the **Keys** button on `http://127.0.0.1:5500/index.html` to override settings in browser storage).
5. Install Python dependencies (if not already present in `.venv` or `.pylibs`):
   ```powershell
   pip install -r server/requirements.txt
   ```
   *(On Windows systems where Smart App Control blocks `.venv\Scripts\python.exe`, `server/dev.mjs` and `scripts/test.mjs` automatically locate signed `uv` Python runtimes and `.pylibs`.)*
