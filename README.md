# SportPulse — Multi-Sport Event & Tournament Management System

A clean, modern multi-sport event management platform with a **Python FastAPI** backend, a modular **HTML/ES-Module** frontend styled in an airy Bento-grid layout, and live **PostgreSQL + Auth** powered by **Supabase**.

---

## Starter Login Accounts (Username or Email)

Sign in on **`login.html`** directly using the short **username** (or email) and password:

| Role | Username | Email | Password |
| :--- | :--- | :--- | :--- |
| **Organizer (Admin)** | `admin` | `admin@sportsportal.com` | `Password123!` |
| **Official Scorekeeper** | `scorekeeper` | `scorekeeper@sportsportal.com` | `Password123!` |
| **Athlete / Viewer** | `athlete` | `athlete@sportsportal.com` | `Password123!` |

> Admins can create new confirmed users, edit usernames/roles, reset passwords, deactivate accounts, or remove users directly in **Operations → Users**.

---

## Key Features & Clean Workflow

- **Clean Empty Initial Slate**: Starts with zero pre-seeded events, sports, teams, players, venues, equipment, or notices so you add everything on your own.
- **Create Events with Inline Sports & Participating Teams**: When creating or editing an event, add custom sports right inside the modal and enter participating teams (e.g. `White Eagles Society`, `Golden Dragon`, `Black Bulls`, `Red Phoenix`, `Gray Wolves`) — each team is automatically enrolled across every selected sport with custom badge colors.
- **Per-Sport Bracketing & Auto-BYEs**: Generate seeded **Single-Elimination** brackets (with automatic BYE advancement for odd team counts like 3, 5, 6, 7), **Round-Robin** pools, or **Heat Sheets** per sport — even before adding venues (`Venue TBD`). Finalizing a bracket match automatically advances the winner to the next round and crowns the champion.
- **Role-Targeted Schedule Announcements & Working Notifications**: Admins publish schedule notices targeted to `All Users`, `Athletes`, `Scorekeepers`, or `Admins`. Every role receives unread indicators inside the interactive topbar **Notification Bell (`🔔`)** and on their Dashboard & Notices pages.
- **Admin Administration Tools**:
  - **User Management** (`Operations → Users`): Full account CRUD, role assignment, password reset, enable/disable toggle.
  - **System Audit Logs** (`Operations → Audit Logs`): Admin-only immutable trail of actions and mandatory score-correction reasons, searchable and exportable to CSV.
  - **Editable Login Page** (`Operations → Login Page`): Live side-by-side editor for every headline, highlight card, description, and brand name displayed on `login.html` and `register.html`.

---

## Role-Based Module Distribution

| Role | Top Navigation Modules | Available Sub-Modules & Permissions |
| :--- | :--- | :--- |
| **`admin`** | `Dashboard`, `Events`, `Matches`, `Rosters`, `Operations` | Full CRUD on Events, Sports, Registrations, Teams, Players, Schedules, Brackets, Live Scoring, Attendance/Box Scores, Standings/CSVs, Role-Targeted Notices, Venues, Equipment, **User Management**, **System Audit Logs**, **Login Page Editor** |
| **`scorekeeper`** | `Dashboard`, `Matches`, `Rosters`, `Operations` | View Schedule, **Live Scoring** (with post-finalization audit correction reason), Score in **Bracket Tree**, **Attendance Roll Call**, **Box Scores**, Season Leaders, Standings/CSVs, Scorekeeper/All Notices, View Venues, **Equipment Check-Out / Check-In** |
| **`athlete`** | `Dashboard`, `Events`, `Matches`, `Rosters`, `Operations` | Read-only Events & Sports, Schedule, Bracket Tree, Teams & Players, Season Leaders & read-only Attendance/Box Scores, Standings/CSVs, Athlete/All Notices, Venues |

---

## Quick Start

### 1. Run Both Client & Server
From the project root:
```bash
npm run dev
```
Or launch each service separately:
```bash
cd server
npm run dev
```
```bash
cd client
npm run dev
```

- **Login Portal**: http://127.0.0.1:5500/login.html
- **FastAPI Docs**: http://127.0.0.1:8000/docs

### 2. Database Setup / Migration
- Fresh database: run `database/schema.sql`.
- Existing database upgrade: run `database/migrations/20261208_usernames_settings_event_teams.sql`.

### 3. Run Automated Tests
```bash
npm test
```
