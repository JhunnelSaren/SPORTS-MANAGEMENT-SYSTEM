# SportPulse — Multi-Sport Event & Tournament Management System

A clean, modern multi-sport event management platform with a **Python FastAPI** backend, a modular **HTML/ES-Module** frontend styled with an airy Bento-grid UI, and live **PostgreSQL + Auth** powered by **Supabase**.

---

## Core Design & Workflow

1. **Manual Event Creation & Custom Sport Selection**
   - No pre-seeded event lock-in: organizers manually create each event (for example, `"ACLC Palaro"` or `"Intramurals 2026"`) and choose which sports are included (`basketball`, `volleyball`, `chess`, `swimming`, `esports`, etc.) from the master 32-sport catalog.
2. **Five Clean Top-Level Modules with Inner Sub-Modules**
   - **`Dashboard`** (`dashboard.html`): Bento overview cards (`Active Events`, `Teams & Athletes`, `Match Volume` progress bar, `Medical Readiness` SVG arc gauge, `Sport Activity` weekly chart, and `Recent & Upcoming Matches`).
   - **`Events`** (`events.html`): `My Events` (create/edit events + select included sports) · `Sports Catalog` (32+ multi-rule sports) · `Team Registrations` (event entries).
   - **`Matches`** (`matches.html`): `Schedule` (create fixtures within included event sports) · `Live Scoring` (quarter/set/round/heat/chess scorekeeper with mandatory post-finalization audit reason) · `Bracket Tree`.
   - **`Rosters`** (`rosters.html`): `Teams` (team manager & captain assignment) · `Players & Medical` (`PLR-XXXX` registry, medical clearance, career history) · `Attendance & Box Scores`.
   - **`Operations`** (`operations.html`): `Standings & Reports` (rankings + CSV exports) · `Venues` (courts & conflict checks) · `Equipment` (inventory check-out/return) · `Notices & Audit` (announcements & immutable activity trail).
3. **3-Role Access Control (No Demo Mode)**
   - **`admin`** (Organizer Admin): Full system setup — create/edit events, select included sports, manage sports catalog, register teams, manage athletes, schedule matches, review operations, post announcements, view audit trail.
   - **`scorekeeper`** (Official Scorekeeper): Live scoring, match attendance roll call, player box scores, and equipment check-out/return.
   - **`athlete`** (Athlete / Viewer): Read-only view across schedules, brackets, standings, player stats, venues, and announcements.

---

## Starter Accounts (Live Supabase Auth)

| Role | Email | Password |
| :--- | :--- | :--- |
| **Organizer Admin** | `admin@sportsportal.com` | `Password123!` |
| **Official Scorekeeper** | `scorekeeper@sportsportal.com` | `Password123!` |
| **Athlete / Viewer** | `athlete@sportsportal.com` | `Password123!` |

> You can also register new accounts directly on [register.html](client/register.html). Note that public registrations depend on your Supabase project's Auth email-confirmation policy (`mailer_autoconfirm`).

---

## Architecture & Directory Structure

```text
SPORTS MANAGEMENT SYSTEM/
├── package.json                  # Unified root scripts (npm run dev, npm test)
├── .env                          # Environment config (never commit secrets)
├── database/
│   ├── schema.sql                # Clean PostgreSQL schema, 3-role RLS & master sports seed
│   └── migrations/
│       └── 20261208_clean_events_pivot.sql
├── server/                       # FastAPI Backend (:8000)
│   ├── main.py
│   ├── config.py
│   ├── database.py
│   ├── auth.py
│   ├── models.py
│   ├── dev.mjs
│   ├── package.json
│   ├── routers/                  # auth, sports, teams, athletes, registrations, matches, venues, equipment, attendance, statistics, announcements, reports, audit
│   ├── services/                 # scoring.py, bracket.py
│   └── tests/test_system.py
└── client/                       # Frontend Static App (:5500)
    ├── index.html
    ├── login.html
    ├── register.html
    ├── dashboard.html
    ├── events.html
    ├── matches.html
    ├── rosters.html
    ├── operations.html
    ├── css/styles.css
    ├── dev.mjs
    ├── package.json
    └── js/
        ├── api.js, auth.js, config.js, shell.js, state.js, ui.js
        ├── pages/                # auth-shared.js, login.js, register.js
        └── modules/              # dashboard.js, events.js, matches.js, scoring-modal.js, rosters.js, operations.js
```

---

## Quick Start

### 1. Install Dependencies
```bash
npm install
pip install -r server/requirements.txt
```

### 2. Configure Database (Supabase / PostgreSQL)
Run `database/schema.sql` for a fresh database, or `database/migrations/20261208_clean_events_pivot.sql` to upgrade an existing instance cleanly.

### 3. Run Both Client & Server
From the project root:
```bash
npm run dev
```
Or start each service independently in separate terminals:
```bash
cd server
npm run dev
```
```bash
cd client
npm run dev
```

- **Frontend UI**: http://127.0.0.1:5500/login.html
- **FastAPI Docs**: http://127.0.0.1:8000/docs

### 4. Run Automated Tests
```bash
npm test
```
