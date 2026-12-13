# School / College Sports Management System (SC-SMS)

A full-stack **React + Vite + TypeScript** and **Node.js + Express + TypeScript** platform backed by **Supabase PostgreSQL**, implementing **7 role-based access levels**, **16 integrated management modules**, Row Level Security (RLS), live analytics dashboards, tournament bracket generation, conflict-checked scheduling, referee score verification, and PDF/Excel reporting.

---

## Tech Stack

- **Frontend (`frontend/`)**: React 18, Vite 6, TypeScript, Tailwind CSS, Lucide React, React Router v7, TanStack Query, React Hook Form / Zod, Recharts, jsPDF (`jspdf-autotable`), ExcelJS, Supabase JS & Realtime
- **Backend (`backend/`)**: Node.js, Express 4, TypeScript, Zod, Helmet, CORS, Vitest & Supertest
- **Database**: Supabase PostgreSQL (`db.znmttolxnbmujftedhqy.supabase.co`, 46 tables with Row Level Security)
- **Preserved Legacy Portal**: Python FastAPI (`server/`) + Vanilla HTML (`client/`) available anytime via `npm run legacy:dev`

---

## Starter Role Accounts (All Passwords: `Password123!`)

Sign in using either the short **username** or institutional email:

| SC-SMS Role | Canonical Code | Username | Institutional Email |
| :--- | :--- | :--- | :--- |
| **Super Administrator** | `super_admin` | `admin` | `admin@sportsportal.com` |
| **Sports Coordinator** | `sports_coordinator` | `coordinator` | `coordinator@sportsportal.com` |
| **Coach** | `coach` | `coach` | `coach@sportsportal.com` |
| **Student-Athlete** | `student_athlete` | `athlete` | `athlete@sportsportal.com` |
| **Referee / Official** | `referee` | `referee` | `referee@sportsportal.com` |
| **Equipment Manager** | `equipment_manager` | `equipment` | `equipment@sportsportal.com` |
| **Medical Staff** | `medical_staff` | `medical` | `medical@sportsportal.com` |

---

## Quick Start Commands

### 1. Run Both Backend & Frontend Together
From the project root:
```bash
npm run dev
```
Or start each workspace service individually in separate terminals:
```bash
cd backend
npm run dev
```
```bash
cd frontend
npm run dev
```

- **SC-SMS Web App**: http://127.0.0.1:5173
- **SC-SMS REST API Health**: http://127.0.0.1:5000/api/health

### 2. Build & Automated Tests
```bash
npm run build
npm test
```

### 3. Legacy Python / Vanilla HTML App (Preserved)
```bash
npm run legacy:dev
```

---

## Environment Configuration

Copy `.env.example` to `.env` at the repository root and configure your keys (never commit `.env` or expose `SUPABASE_SERVICE_ROLE_KEY` or `DATABASE_URL` in frontend bundles):
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`
- Optional for direct Postgres pool / Admin SDK: `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`

---

## Documentation
- Database Schema & RLS Architecture: [`docs/DATABASE.md`](docs/DATABASE.md)
- REST API Endpoint Reference: [`docs/API.md`](docs/API.md)
- Development & Migration Ledger: [`DEVELOPMENT_PROGRESS.md`](DEVELOPMENT_PROGRESS.md)
- Migrations & Seed SQL: [`database/migrations/`](database/migrations/) and [`database/seeds/scsms_seed.sql`](database/seeds/scsms_seed.sql)
