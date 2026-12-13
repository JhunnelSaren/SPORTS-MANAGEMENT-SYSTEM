# SC-SMS Development Progress Ledger

Last Audited: 2026-12-14

## Architecture Overview
- **SC-SMS Application (`frontend/` + `backend/`)**: React + Vite + TypeScript + Tailwind CSS frontend and Node.js + Express + TypeScript REST API backed by **Supabase PostgreSQL** (`znmttolxnbmujftedhqy`, 46 public tables with RLS enabled) and 7 canonical user roles.
- **Preserved Legacy Portal (`client/` + `server/`)**: Original Python FastAPI + Vanilla HTML application preserved via `npm run legacy:dev`.

---

## Completed & Verified Modules
- [x] **Database Architecture & Migrations (`database/migrations/20261213_01..05`, `20261214_06`..`10`)**
  - Applied and verified 10 additive migrations on live Supabase PostgreSQL (`znmttolxnbmujftedhqy`), including Storage bucket policies on `sports-media` (expanded in Migration 10 so every authenticated user can upload to `avatars/<uid>/...` and `athletes/<uid>/...`), `event_sports.bracket_format`, single-Admin unique constraint (`uq_single_system_admin` + `resolve_login_email` alias support for `admin` -> sole Admin), `team_points` ledger, and editable login/dashboard branding columns on `system_settings` + public `get_public_branding()` RPC.
  - Normalized 7-role RBAC (`roles`, `permissions`, `role_permissions`), `academic_years`, `students`, `coaches`, `team_coaches`, `team_members`, `events`, `tournament_teams`, `officials`, `match_results`, `match_officials`, `training_sessions`, `match_attendance`, `game_schedules`, `performance_records`, `performance_statistics`, `athlete_achievements`, `equipment_categories`, `equipment_transactions`, `facility_reservations`, `facility_maintenance`, `injury_records`, `medical_clearances`, `notifications` (Supabase Realtime), `audit_logs`, `system_settings`.
  - Audited via Supabase Advisors: zero `unindexed_foreign_keys`, zero `auth_rls_initplan`, zero `multiple_permissive_policies`, RLS enabled on all 46 public tables.
- [x] **Authentication, Session Hydration & 7-Role RBAC**
  - Verified login (`admin`, `coordinator`, `coach`, `athlete`, `referee`, `equipment`, `medical`), `AppShell` session hydration guard (direct `/medical` deep-link stays on `/medical` showing `Restricted Module` for non-medical roles), and server + PostgreSQL RLS isolation on `/api/medical/*`.
- [x] **Backend API & Business Logic (`backend/`)**
  - Verified TypeScript compilation (`tsc`), production build (`npm run build`), and automated Vitest + Supertest integration suite (`10/10` passing in `backend/tests/api.test.ts`).
  - Tested live Supabase operations against `super_admin`, `sports_coordinator`, `coach`, `student_athlete`, `referee`, `equipment_manager`, and `medical_staff`: Sport/Tournament creation (`event_sports` RLS), Athlete registration & duplicate Student ID `409`, lower-privilege Athlete PII/medical field stripping, Medical injury create/patch/RBAC, Equipment stock ledger math + borrow transaction, Announcement -> Notification inbox fan-out, Settings active Academic Year lookup.
- [x] **Login Redesign, Single Admin Control, Scorekeeper Points & Full Admin CRUD (2026-12-14)**
  - **Login Page (`LoginPage.tsx`)**: Redesigned to match the reference dark monochrome athletic aesthetic using generated hero photography (`frontend/src/assets/login-hero.jpg`) and dashboard Navy (`#142B4A`), Sports Blue (`#2563EB`), and Orange (`#F59E0B`) geometric accents, minimal underline inputs, centered crest + `PLEASE LOG IN`, and crisp `LOGIN` button.
  - **Single Admin & Full CRUD (`admin_create_user`, `admin_update_user`, `UsersPage`, `EventsPage`, `SchedulesPage`, `ResultsPage`)**: Enforced 1-Admin DB partial unique index keeping `jhunnelsaren10` (`jhunnelsaren10@gmail.com`) as sole Admin; enabled permanent Delete & Edit across Events, Sports Catalog, Teams, Matches, Match Scores, and Team Points.
  - **Scorekeeper Team/Sport Points & Quick Match Scoring (`results.routes.ts`, `ResultsPage`, `EventsPage`)**: Added `POST /api/matches/quick-score` and `team_points` CRUD so Scorekeepers and Admin can update match scores and award/adjust points for specific teams or sports with live standings calculation.
  - **Team Logos (`TeamBadge`, `EventsPage`, `ResultsPage`)**: Added file upload & URL persistence for `teams.logo_url` and displayed logos/contrast-checked badges in Team tables, Brackets, Match Schedules, Scoring tables, and Verified Standings.
  - **Events-First Hierarchy (`EventsPage`)**: Removed top-level standalone Team Management (`/teams`) and Sports Categories (`/sports`) navigation so Sports Catalog and Team Registration live strictly inside each clicked Created Event (`GET /api/tournaments/:id/workspace`, `POST/DELETE /api/tournaments/:id/sports`), giving each Event isolated per-sport Schedule, Bracketing, Scores & Standings, Teams & Logos, and Sports Catalog views.
  - **Strict Role Access (`AppShell`, `App`, `ProfilePage`, Backend API guards)**:
    - `student_athlete`: Auto-routes to `/events`; sidebar scoped strictly to `Events` (read-only Schedule, Bracketing, Scores & Standings per selected Event/Sport) and `My Profile` (`/profile` with avatar upload + self-service editing via `GET/PUT /api/athletes/me/profile`); blocked from admin/coach/directory/scoring management routes.
    - `referee` (`scorekeeper`): Auto-routes to `/results`; sidebar scoped strictly to `Match Scoring` (`/results` with cascading Event -> Sport filter & `Fill / Update Score`) and `Events`; blocked from `/athletes`, `/coaches`, `/dashboard`, `/medical`, `/users`, etc.
  - **Editable Branding, Universal Profile Photos & Login Stability (2026-12-14)**:
    - **Login Resolution & Port Binding (`server.ts`, `health.routes.ts`, `auth.routes.ts`)**: Explicitly bound Express API to `127.0.0.1:5000`, replaced restricted `anon` health query with `public.get_public_branding()` (`database_connected: true`), and updated `resolve_login_email` so typing `admin` or `jhunnelsaren10` resolves to the sole Admin login cleanly.
    - **Admin-Editable Logos, Header Label & Login Description (`SettingsPage`, `LoginPage`, `DashboardPage`, `AppShell`)**: Sole Admin can upload/edit both Dashboard Logo (`school_logo_url`), Login Crest Logo (`login_logo_url`), Dashboard Header Label (`dashboard_header_label`), Login Heading (`login_heading`), and Login Description (`login_description`) while keeping `Username or Email` and `Password` labels fixed on Login.
    - **Universal User Profile Photos (`ProfilePage`, `AppShell`, `GET/PUT /api/auth/profile`)**: Enabled `My Profile` (`/profile`) for all 7 roles (including Admin and Scorekeeper) with storage avatar upload (`avatars/<uid>/...`) displayed live in the topbar user badge.
  - Verified live via Vite/Express browser testing across `admin`, `athlete`, and `scorekeeper` logins (`0` console errors, `0` horizontal overflow), with test fixtures cleaned from PostgreSQL afterwards.

---

## Audit Fixes Applied (2026-12-14)
1. **PostgreSQL RLS Alignment (`20261214_06_scsms_audit_fixes.sql`)**: Updated legacy `private.current_user_role() = 'admin'` policies on `event_sports`, `team_rosters`, `tournament_registrations`, `match_participants`, `player_statistics`, `equipment_logs`, `activity_logs`, and `site_settings` to use `private.has_any_role(...)` so `sports_coordinator` and `super_admin` do not hit `42501` RLS errors; added missing FK index `idx_training_sessions_created_by`.
2. **Notification Delivery Bug (`backend/src/routes/communications.routes.ts`)**: Switched announcement recipient lookup from unauthenticated anon fallback to caller-scoped `db` (`req.db!`), fixing silent empty notification fan-out when `SUPABASE_SERVICE_ROLE_KEY` is unset.
3. **Privacy Hardening (`backend/src/routes/athletes.routes.ts`)**: Stripped `medical_clearance`, `emergency_contact_*`, `contact_number`, and `email` on `GET /api/athletes/:id` for lower-privilege non-staff/non-self roles.
4. **Backend Completeness**: Added date-range validation & `event_sports` sync on `PATCH /events/:id` and `PATCH /tournaments/:id`, Academic Year join on `GET /api/settings`, `DELETE /api/coaches/:id/assign-team/:teamId`, `DELETE /api/officials/:id`, `PATCH /api/training-sessions/:id`, `DELETE /api/performance/achievements/:id`, and `PATCH /api/facilities/maintenance/:id`.
5. **Frontend Action & CRUD Fixes**:
   - Fixed `AttendancePage` Save Roll Call bug where default `present` selections disabled saving (`disabled` check + quick-mark controls + full default `'present'` batch save).
   - Fixed `TournamentsPage` bracket toast count (`created_count`), overwrite `ConfirmDialog`, and added `+ New Term` (`POST /api/academic-years`).
   - Fixed `AthletesPage` achievements field mapping (`category` / `award_date`) and `ReportsPage` deterministic React row keys (`DataTable` `(row, idx)`).
   - Added missing UI controls across `CoachesPage` (unassign team), `SchedulesPage` (Officials Registry tab + Add/Archive Official, Training Edit + confirmations), `PerformancePage` (Log/Delete Achievement + confirmations), `EquipmentPage` (Edit Item, Add Category + Archive confirmation), `FacilitiesPage` (Reservation Complete/Cancel, Maintenance Start/Complete + Venue Archive confirmation), `MedicalPage` (Update/Delete Injury + Linked Injury selector + confirmation), and `AnnouncementsPage` (Edit + Pin/Unpin toggle + confirmation).

---

## Remaining Tasks & Unresolved Items
1. **Unresolved Environment / Deployment Configuration**:
   - `SUPABASE_SERVICE_ROLE_KEY` and IPv4 Session Pooler `DATABASE_URL` credentials are not set in `.env` (direct IPv6 port `5432` on `db.znmttolxnbmujftedhqy.supabase.co` is unreachable on this local network). All operations currently run securely via Supabase HTTPS API + confirmed `SECURITY DEFINER` RPCs; populate those credentials before production Node hosting if using direct `pg` pooling.
   - **Supabase Security Advisor Warning (`auth_leaked_password_protection`)**: Leaked password protection (HaveIBeenPwned check) is currently disabled in Supabase Dashboard Auth settings (`WARN`) — enable in **Supabase Dashboard -> Authentication -> Providers / Password Security** when moving to production.
   - **Supabase Security Advisor Info (`SECURITY DEFINER` in `public`)**: `resolve_login_email` (`anon`/`authenticated`) and `admin_create_user` / `admin_update_user` / `admin_delete_user` (`authenticated`) remain in `public` so PostgREST RPC works without `SUPABASE_SERVICE_ROLE_KEY`; all `admin_*` functions strictly guard against non-`super_admin` callers (`ERRCODE = '42501'`).
2. **Next Feature Verification Recommendations**:
   - All core role flows (`admin`, `athlete`, `scorekeeper`), event-scoped sports/teams/logos, bracket generation -> preliminary score submission, and cascading `/results` filters have been tested live. Run full Coordinator score verification -> official standings recalculation & multi-match elimination bracket progression checks as tournament schedules grow.
