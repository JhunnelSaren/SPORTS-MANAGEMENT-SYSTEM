-- ============================================================================
-- SC-SMS Migration 05: Covering Foreign-Key Indexes + Default Academic Year +
-- Missing Role Starter Accounts (All 7 SC-SMS Roles Ready for Login)
-- ============================================================================

-- Covering indexes for all new foreign keys (performance advisor clean)
CREATE INDEX IF NOT EXISTS idx_announcements_event ON public.announcements(event_id);
CREATE INDEX IF NOT EXISTS idx_athlete_achievements_tourn ON public.athlete_achievements(tournament_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_equipment_category ON public.equipment(category_id);
CREATE INDEX IF NOT EXISTS idx_eq_tx_borrower ON public.equipment_transactions(borrower_profile_id);
CREATE INDEX IF NOT EXISTS idx_eq_tx_coach ON public.equipment_transactions(coach_id);
CREATE INDEX IF NOT EXISTS idx_eq_tx_recorded_by ON public.equipment_transactions(recorded_by);
CREATE INDEX IF NOT EXISTS idx_eq_tx_team ON public.equipment_transactions(team_id);
CREATE INDEX IF NOT EXISTS idx_events_ay ON public.events(academic_year_id);
CREATE INDEX IF NOT EXISTS idx_events_created_by ON public.events(created_by);
CREATE INDEX IF NOT EXISTS idx_fac_maint_reported_by ON public.facility_maintenance(reported_by);
CREATE INDEX IF NOT EXISTS idx_fac_res_match ON public.facility_reservations(match_id);
CREATE INDEX IF NOT EXISTS idx_fac_res_reserved_by ON public.facility_reservations(reserved_by);
CREATE INDEX IF NOT EXISTS idx_fac_res_team ON public.facility_reservations(team_id);
CREATE INDEX IF NOT EXISTS idx_fac_res_training ON public.facility_reservations(training_session_id);
CREATE INDEX IF NOT EXISTS idx_injury_reported_by ON public.injury_records(reported_by);
CREATE INDEX IF NOT EXISTS idx_match_att_recorded_by ON public.match_attendance(recorded_by);
CREATE INDEX IF NOT EXISTS idx_match_att_team ON public.match_attendance(team_id);
CREATE INDEX IF NOT EXISTS idx_match_results_submitted_by ON public.match_results(submitted_by);
CREATE INDEX IF NOT EXISTS idx_match_results_verified_by ON public.match_results(verified_by);
CREATE INDEX IF NOT EXISTS idx_match_results_winner ON public.match_results(winner_team_id);
CREATE INDEX IF NOT EXISTS idx_matches_verified_by ON public.matches(verified_by);
CREATE INDEX IF NOT EXISTS idx_med_clear_assessed_by ON public.medical_clearances(assessed_by);
CREATE INDEX IF NOT EXISTS idx_med_clear_injury ON public.medical_clearances(injury_record_id);
CREATE INDEX IF NOT EXISTS idx_notif_announcement ON public.notifications(announcement_id);
CREATE INDEX IF NOT EXISTS idx_officials_spec_sport ON public.officials(specialization_sport_id);
CREATE INDEX IF NOT EXISTS idx_perf_rec_match ON public.performance_records(match_id);
CREATE INDEX IF NOT EXISTS idx_perf_rec_recorded_by ON public.performance_records(recorded_by);
CREATE INDEX IF NOT EXISTS idx_perf_rec_team ON public.performance_records(team_id);
CREATE INDEX IF NOT EXISTS idx_perf_rec_training ON public.performance_records(training_session_id);
CREATE INDEX IF NOT EXISTS idx_sys_settings_ay ON public.system_settings(current_academic_year_id);
CREATE INDEX IF NOT EXISTS idx_sys_settings_updated_by ON public.system_settings(updated_by);
CREATE INDEX IF NOT EXISTS idx_tourn_teams_sport ON public.tournament_teams(sport_id);
CREATE INDEX IF NOT EXISTS idx_tournaments_event ON public.tournaments(event_id);
CREATE INDEX IF NOT EXISTS idx_training_sessions_coach ON public.training_sessions(coach_id);

-- Seed default Academic Year & link System Settings
INSERT INTO public.academic_years (name, semester, start_date, end_date, is_current)
VALUES ('2026-2027', '1st Semester', '2026-08-01', '2027-01-31', true)
ON CONFLICT (name, semester) DO NOTHING;

UPDATE public.system_settings
SET current_academic_year_id = (SELECT id FROM public.academic_years WHERE is_current = true LIMIT 1)
WHERE id = 'default' AND current_academic_year_id IS NULL;

-- Idempotently ensure confirmed starter user accounts exist for all missing SC-SMS roles
-- Password for all starter test accounts: Password123!
DO $$
DECLARE
    rec record;
    v_uid uuid;
    v_role_id uuid;
    v_hash text := extensions.crypt('Password123!', extensions.gen_salt('bf', 10));
    v_now timestamptz := now();
BEGIN
    FOR rec IN
        SELECT * FROM (VALUES
            ('coordinator', 'coordinator@sportsportal.com', 'Elena Cruz', 'sports_coordinator'),
            ('coach', 'coach@sportsportal.com', 'Marco Reyes', 'coach'),
            ('referee', 'referee@sportsportal.com', 'Carlos Tan', 'referee'),
            ('equipment', 'equipment@sportsportal.com', 'Lester Gomez', 'equipment_manager'),
            ('medical', 'medical@sportsportal.com', 'Dr. Mara Santos', 'medical_staff')
        ) AS t(uname, email, fname, urole)
    LOOP
        IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE lower(username) = rec.uname)
           AND NOT EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = rec.email) THEN
            v_uid := gen_random_uuid();
            SELECT id INTO v_role_id FROM public.roles WHERE code = rec.urole;

            INSERT INTO auth.users (
                instance_id, id, aud, role, email, encrypted_password,
                email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                confirmation_token, recovery_token, email_change_token_new, email_change,
                created_at, updated_at, is_sso_user, is_anonymous
            )
            VALUES (
                '00000000-0000-0000-0000-000000000000'::uuid,
                v_uid,
                'authenticated',
                'authenticated',
                rec.email,
                v_hash,
                v_now,
                jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', rec.urole),
                jsonb_build_object('username', rec.uname, 'full_name', rec.fname),
                '', '', '', '',
                v_now, v_now, false, false
            );

            INSERT INTO auth.identities (
                id, user_id, provider_id, identity_data, provider,
                last_sign_in_at, created_at, updated_at
            )
            VALUES (
                gen_random_uuid(),
                v_uid,
                v_uid::text,
                jsonb_build_object('sub', v_uid::text, 'email', rec.email, 'email_verified', true, 'phone_verified', false),
                'email',
                v_now, v_now, v_now
            );

            INSERT INTO public.profiles (id, email, username, full_name, role, role_id, is_active, created_at, updated_at)
            VALUES (v_uid, rec.email, rec.uname, rec.fname, rec.urole, v_role_id, true, v_now, v_now)
            ON CONFLICT (id) DO UPDATE
                SET username = EXCLUDED.username,
                    full_name = EXCLUDED.full_name,
                    role = EXCLUDED.role,
                    role_id = EXCLUDED.role_id,
                    is_active = true,
                    updated_at = v_now;
        END IF;
    END LOOP;
END $$;

-- Link Coach & Official profile rows idempotently so Coach & Referee accounts have roster/officiating profiles
INSERT INTO public.coaches (profile_id, full_name, email, specialization, years_experience, certification, status)
SELECT p.id, p.full_name, p.email, 'Basketball & Team Conditioning', 6, 'FIBA Level 1 Coach', 'active'
FROM public.profiles p
WHERE p.username = 'coach'
  AND NOT EXISTS (SELECT 1 FROM public.coaches c WHERE c.profile_id = p.id);

INSERT INTO public.officials (profile_id, full_name, email, license_number, certification_level, status)
SELECT p.id, p.full_name, p.email, 'LIC-REF-2026-01', 'National', 'active'
FROM public.profiles p
WHERE p.username = 'referee'
  AND NOT EXISTS (SELECT 1 FROM public.officials o WHERE o.profile_id = p.id);
