# SC-SMS REST API Documentation

Base URL (Development): `http://127.0.0.1:5000/api`

All endpoints except `GET /api/health`, `GET /api/auth/branding`, and `POST /api/auth/resolve-login` require a valid Supabase JWT bearer token:
```
Authorization: Bearer <access_token>
```

Roles enforced server-side via PostgreSQL `profiles` + `roles` + `role_permissions`:
- `super_admin` (Super Administrator)
- `sports_coordinator` (Sports Coordinator)
- `coach` (Coach)
- `student_athlete` (Student-Athlete)
- `referee` (Referee / Sports Official)
- `equipment_manager` (Equipment Manager)
- `medical_staff` (Medical Staff)

---

## Authentication & System Health

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | Server & Supabase PostgreSQL connectivity verification |
| `GET` | `/api/auth/branding` | Public | Returns public login & dashboard branding (`school_logo_url`, `login_logo_url`, `login_heading`, `login_description`, `dashboard_header_label`) |
| `POST` | `/api/auth/resolve-login` | Public | Resolves username (including `admin` alias to sole admin), student ID, or email `{ identifier }` to login email |
| `GET` | `/api/auth/me` | Authenticated | Returns canonical profile role, avatar URL, status & granted DB permissions |
| `GET/PUT` | `/api/auth/profile` | Authenticated (Self) | Universal self-service profile (`full_name` & `avatar_url`) read/update for all roles including Admin |

## Dashboard & Core Sports Modules

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/dashboard/summary` | Authenticated | Live DB KPIs, attendance/equipment summaries & Recharts datasets |
| `GET` | `/api/athletes/me/profile` | Authenticated (Self) | Returns logged-in user's profile, own linked `athletes` record & assigned teams |
| `PUT` | `/api/athletes/me/profile` | Authenticated (Self) | Student-Athlete self-service profile edit & avatar/photo URL sync (`athletes/<uid>/...`) |
| `GET` | `/api/athletes` | Super Admin, Coordinator, Coach, Medical | Filterable directory (strictly blocked `403` for `student_athlete` & `referee`) |
| `GET` | `/api/athletes/:id` | Staff or Own `profile_id` | Detailed athlete profile, assigned teams, stats & achievements (`403` for other non-staff users) |
| `POST` | `/api/athletes` | Super Admin, Coordinator | Register athlete with duplicate Student ID rejection (`409`) |
| `PATCH/DELETE` | `/api/athletes/:id` | Super Admin, Coordinator | Update or soft-archive student-athlete |
| `GET` | `/api/coaches` | Super Admin, Coordinator, Coach | List coaches with assigned teams & training session counts |
| `POST/PATCH/DELETE` | `/api/coaches` | Super Admin, Coordinator | Coach CRUD operations |
| `POST` | `/api/coaches/:id/assign-team` | Super Admin, Coordinator | Assign coach (`head_coach`, `assistant_coach`, `trainer`) to team |
| `GET/POST/PATCH/DELETE` | `/api/sports` | Read: All · Write: Admin, Coordinator | Manage sports categories, scoring types, divisions & `stat_schema` |
| `GET/POST/PATCH/DELETE` | `/api/teams` | Read: All · Write: Admin, Coordinator | Team CRUD + optional `?tournament_id=` / `?sport_id=` filters, `logo_url`, & tournament registration |
| `GET/POST/DELETE` | `/api/teams/:id/members` | Read: All · Write: Admin, Coordinator | Manage roster assignments & duplicate tournament athlete enforcement |

## Competitions, Schedules, Results & Performance

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET/POST/PATCH/DELETE` | `/api/academic-years` | Read: All · Patch: Admin, Coord · Delete: Admin | Manage academic terms & active year flag |
| `GET/POST/PATCH/DELETE` | `/api/events` | Read: All · Write: Admin, Coordinator | Manage school sports events |
| `GET/POST/PATCH/DELETE` | `/api/tournaments` | Read: All · Write: Admin, Coordinator | Multi-sport event / tournament setup |
| `GET` | `/api/tournaments/:id/workspace` | Authenticated | Event-scoped workspace (`tournament`, `includedSports`, `allSports`, `teams`, `matches`) |
| `POST/DELETE` | `/api/tournaments/:id/sports` | Admin, Coordinator | Add or remove sports & per-sport bracket format inside a specific event |
| `POST` | `/api/tournaments/:id/brackets/generate` | Admin, Coordinator | Generate `SINGLE_ELIMINATION`, `DOUBLE_ELIMINATION`, or `ROUND_ROBIN` brackets |
| `GET/POST/PATCH/DELETE` | `/api/officials` | Read: All (PII staff-only) · Write: Admin, Coordinator | Referee / sports official registry |
| `GET/POST/PATCH/DELETE` | `/api/schedules` | Read: All · Write: Admin, Coordinator | Conflict-checked game schedules, edits, cancellations & permanent match deletion |
| `GET/POST/PATCH/DELETE` | `/api/training-sessions` | Read: All · Write: Admin, Coordinator, Coach | Venue-conflict-checked practice scheduling |
| `POST` | `/api/matches/quick-score` | Admin, Coordinator, Referee | Record quick match score directly between two event teams |
| `POST` | `/api/matches/:id/result` | Admin, Coordinator, Referee | Fill/update match scores cleanly |
| `DELETE` | `/api/matches/:id/result` | Admin, Coordinator | Clear/delete recorded score for a match |
| `POST` | `/api/matches/:id/verify` | Admin, Coordinator | Verify or dispute submitted scores & trigger bracket advancement |
| `GET/POST/PATCH/DELETE` | `/api/team-points` | Read: All · Write/Update: Admin, Coord, Referee · Delete: Admin, Coord | Direct Team & Sport point awards/adjustments ledger |
| `GET` | `/api/standings` | Authenticated | Live standings with `logo_url`, `awarded_points`, and total `standings_points` |
| `GET/POST/PATCH/DELETE` | `/api/performance` | Super Admin, Coordinator, Coach (Delete: Admin, Coord) | Dynamic EAV/key-value athlete performance metrics (`performance_statistics`) |
| `GET/POST/PATCH/DELETE` | `/api/performance/achievements` | Super Admin, Coordinator, Coach (Delete: Admin, Coord) | Record, update & delete athletic awards & honors |

## Operations, Confidential Medical & Reports

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/attendance/summary` | Super Admin, Coordinator, Coach | Combined training + competition attendance rates per athlete |
| `PUT` | `/api/attendance/training/:sessionId` | Admin, Coordinator, Coach | Idempotent batch roll-call (prevents duplicate records) |
| `PUT` | `/api/attendance/match/:matchId` | Admin, Coordinator, Coach | Idempotent competition roll-call |
| `GET/POST/PATCH/DELETE` | `/api/equipment/categories` | Read: Admin, Coord, Coach, EquipMgr · Write: Admin, EquipMgr, Coord · Del: Admin, EquipMgr | Equipment classification categories |
| `GET/POST/PATCH/DELETE` | `/api/equipment` | Read: Admin, Coord, Coach, EquipMgr · Write: Admin, EquipMgr, Coord | Equipment inventory items |
| `POST` | `/api/equipment/:id/transactions` | Admin, EquipMgr, Coordinator | Stock ledger transactions (`borrow`, `return`, `damage`, `missing`, `repair`, `restock`) |
| `GET/POST/PATCH/DELETE` | `/api/facilities` | Read: Admin, Coord, Coach, EquipMgr, Referee · Write: Admin, Coordinator | Venues/courts inventory |
| `POST/PATCH/DELETE` | `/api/facilities/reservations` | Add/Patch: Admin, Coord, Coach · Delete: Admin, Coord | Overlap-checked facility bookings |
| `POST/PATCH/DELETE` | `/api/facilities/maintenance` | Add/Patch: Admin, Coord, EquipMgr · Delete: Admin, Coord | Venue maintenance windows |
| `GET/POST/PATCH/DELETE` | `/api/medical/injuries` | **Super Admin & Medical Staff ONLY** | Strict RBAC + RLS isolated athlete injury registry |
| `GET/POST/PATCH/DELETE` | `/api/medical/clearances` | **Super Admin & Medical Staff ONLY** | Return-to-play assessments updating athlete clearance status |
| `GET/POST/PATCH/DELETE` | `/api/announcements` | Read: All · Write: Admin, Coordinator | Broadcast announcements dispatching real-time `notifications` |
| `GET/PATCH/POST` | `/api/notifications` | Authenticated (own inbox) | Inbox listing, mark single read, `POST /notifications/read-all` |
| `GET` | `/api/reports/:reportType` | Admin, Coordinator, Coach, EquipMgr | Generates real DB payloads for all 11 report types (`?from=&to=`) |

## Administration & Settings

| Method | Endpoint | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET/PUT` | `/api/settings` | Read: All · Write: Super Admin | School name, system title, `dashboard_header_label`, `school_logo_url`, `login_logo_url`, `login_heading`, `login_description`, active academic year & governance flags |
| `GET/POST/PATCH/DELETE` | `/api/users` | Super Admin | Account CRUD (enforcing sole System Administrator rule), activation toggle & password reset |
| `GET` | `/api/roles` | Super Admin | Fetch all 7 RBAC roles & permission catalog |
| `PUT` | `/api/roles/:roleId/permissions` | Super Admin | Persist role permission matrix |
| `GET` | `/api/audit-logs` | Super Admin | Read immutable system activity audit trail (`?module=&action=`) |
