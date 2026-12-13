# SC-SMS PostgreSQL Database Architecture

Database Host: `db.znmttolxnbmujftedhqy.supabase.co` (Supabase Project Ref: `znmttolxnbmujftedhqy`)  
PostgreSQL Engine: 17.x with Row Level Security (RLS) enabled across all **46** public tables.

## Normalized Schema & Relationships

### 1. Authentication, RBAC & Academic Foundation
- `roles` (`id`, `code`, `name`, `description`) — 7 canonical SC-SMS roles (`super_admin`, `sports_coordinator`, `coach`, `student_athlete`, `referee`, `equipment_manager`, `medical_staff`)
- `permissions` (`id`, `code`, `module`, `action`) — 31 granular module permissions
- `role_permissions` (`role_id -> roles.id`, `permission_id -> permissions.id`) — Many-to-many junction table
- `profiles` (`id -> auth.users.id`, `username`, `email`, `full_name`, `role`, `role_id -> roles.id`, `is_active`)
- `academic_years` (`id`, `name`, `semester`, `start_date`, `end_date`, `is_current`)
- `students` (`id`, `student_id_number` UNIQUE, `first_name`, `last_name`, `course`, `year_level`, `section`, `gender`, `email`)

### 2. Core Sports Management
- `sports` (`id`, `name`, `sport_code`, `category`, `participant_type`, `scoring_type`, `min_players`, `max_players`, `divisions`, `stat_schema` JSONB, `is_archived`)
- `athletes` (`id`, `student_id -> students.id`, `student_id_number` partial unique when active, `primary_sport_id -> sports.id`, `height_cm`, `weight_kg`, `medical_clearance`, `is_eligible`, `status`)
- `coaches` (`id`, `profile_id -> profiles.id`, `full_name`, `specialization`, `years_experience`, `certification`, `status`)
- `teams` (`id`, `tournament_id -> tournaments.id`, `sport_id -> sports.id`, `name`, `short_code`, `division`, `captain_player_id -> athletes.id`)
- `team_members` (`team_id -> teams.id`, `athlete_id -> athletes.id`, `jersey_number`, `position`, `is_captain`, `status`)
- `team_coaches` (`team_id -> teams.id`, `coach_id -> coaches.id`, `role_type`)

### 3. Competitions, Scheduling, Scoring & Performance
- `events` (`id`, `academic_year_id -> academic_years.id`, `name`, `theme`, `event_type`, `start_date`, `end_date`, `status`)
- `tournaments` (`id`, `event_id -> events.id`, `name`, `season`, `format`, `included_sport_ids`, `start_date`, `end_date`)
- `tournament_teams` (`tournament_id -> tournaments.id`, `team_id -> teams.id`, `sport_id -> sports.id`, `division`)
- `matches` (`id`, `tournament_id -> tournaments.id`, `sport_id -> sports.id`, `venue_id -> venues.id`, `team_a_id -> teams.id`, `team_b_id -> teams.id`, `winner_team_id -> teams.id`, `verification_status`, `next_match_id -> matches.id`)
- `match_results` (`id`, `match_id -> matches.id` UNIQUE, `team_a_score`, `team_b_score`, `verification_status`, `submitted_by`, `verified_by`)
- `officials` & `match_officials` (`match_id -> matches.id`, `official_id -> officials.id`)
- `training_sessions` (`id`, `team_id -> teams.id`, `coach_id -> coaches.id`, `venue_id -> venues.id`, `start_time`, `end_time`)
- `game_schedules`, `attendance`, `match_attendance`
- `performance_records` (`id`, `athlete_id -> athletes.id`, `sport_id -> sports.id`, `recorded_date`, `overall_rating`)
- `performance_statistics` (`id`, `record_id -> performance_records.id ON DELETE CASCADE`, `stat_key`, `stat_label`, `stat_value`, `unit`)
- `athlete_achievements` (`id`, `athlete_id -> athletes.id`, `tournament_id -> tournaments.id`, `title`, `category`)

### 4. Equipment, Facilities, Medical & Administration
- `equipment_categories`, `equipment`, `equipment_transactions` (`equipment_id -> equipment.id`, `transaction_type`, `quantity`, `team_id`, `coach_id`)
- `venues`, `facility_reservations` (`venue_id -> venues.id`, `team_id`), `facility_maintenance` (`venue_id -> venues.id`)
- `injury_records` & `medical_clearances` — **Strict PostgreSQL RLS**: accessible ONLY when `private.has_any_role(ARRAY['super_admin','medical_staff'])`
- `announcements` & `notifications` (added to `supabase_realtime` publication)
- `audit_logs` & `system_settings`

## Security Helper Functions
- `private.normalized_role()` maps `admin` -> `super_admin`, `scorekeeper` -> `referee`, `athlete` -> `student_athlete`.
- `private.has_any_role(text[])` evaluates authenticated user authorization inside RLS `SELECT`/`INSERT`/`UPDATE`/`DELETE` policies without `auth_rls_initplan` overhead.
