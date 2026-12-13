import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { getAuthSupabase, getScopedSupabase } from '../src/config/supabase.js';
import { isSupabaseConfigured } from '../src/config/env.js';
import {
  calculateVerifiedStandings,
  generateDoubleEliminationSlots,
  generateRoundRobinSlots,
  generateSingleEliminationSlots,
} from '../src/services/bracketService.js';
import { overlaps } from '../src/services/conflictService.js';
import { computeUpdatedStock } from '../src/services/equipmentService.js';
import { normalizeRole } from '../src/types/auth.js';
import {
  clearanceCreateSchema,
  maintenanceCreateSchema,
  performanceCreateSchema,
  reservationCreateSchema,
  systemSettingsUpdateSchema,
} from '../src/validators/schemas.js';

const app = createApp();

describe('SC-SMS Unit Logic', () => {
  it('normalizes all 7 canonical roles and legacy role aliases', () => {
    expect(normalizeRole('admin')).toBe('super_admin');
    expect(normalizeRole('super_admin')).toBe('super_admin');
    expect(normalizeRole('sports_coordinator')).toBe('sports_coordinator');
    expect(normalizeRole('coach')).toBe('coach');
    expect(normalizeRole('scorekeeper')).toBe('referee');
    expect(normalizeRole('referee')).toBe('referee');
    expect(normalizeRole('equipment_manager')).toBe('equipment_manager');
    expect(normalizeRole('medical_staff')).toBe('medical_staff');
    expect(normalizeRole('athlete')).toBe('student_athlete');
    expect(normalizeRole('student_athlete')).toBe('student_athlete');
    expect(normalizeRole(null)).toBe('student_athlete');
  });

  it('generates round robin, single elimination (with BYEs), and double elimination brackets', () => {
    const teams = ['T1', 'T2', 'T3', 'T4', 'T5'].map((id) => ({ id, name: `Team ${id}` }));
    const start = '2026-12-20T09:00:00.000Z';

    const rr = generateRoundRobinSlots(teams, start, 60, 15);
    expect(rr).toHaveLength(10);

    const se = generateSingleEliminationSlots(teams, start, 60, 15);
    expect(se).toHaveLength(7);
    const byeSlots = se.filter((s) => s.round_number === 1 && s.score_details.bye);
    expect(byeSlots.length).toBeGreaterThan(0);

    const de = generateDoubleEliminationSlots(teams, start, 60, 15);
    expect(de.some((s) => s.bracket_slot.startsWith('LB-'))).toBe(true);
    expect(de.some((s) => s.bracket_slot === 'GRAND-FINAL')).toBe(true);
  });

  it('never counts unverified referee submissions in official standings', () => {
    const teams = [
      { id: 'a', name: 'Eagles', short_code: 'EAG' },
      { id: 'b', name: 'Wolves', short_code: 'WLV' },
    ];
    const matches = [
      { id: 'm1', team_a_id: 'a', team_b_id: 'b', status: 'live', verification_status: 'pending_verification' },
      { id: 'm2', team_a_id: 'a', team_b_id: 'b', status: 'completed', verification_status: 'verified' },
    ];

    const pendingOnly = new Map([
      ['m1', { team_a_score: 88, team_b_score: 70, winner_team_id: 'a', is_draw: false, verification_status: 'pending' }],
      ['m2', { team_a_score: 64, team_b_score: 72, winner_team_id: 'b', is_draw: false, verification_status: 'verified' }],
    ]);

    const standings = calculateVerifiedStandings(teams, matches, pendingOnly);
    expect(standings[0].team_id).toBe('b');
    expect(standings[0].played).toBe(1);
    expect(standings[0].wins).toBe(1);
    expect(standings[1].team_id).toBe('a');
    expect(standings[1].losses).toBe(1);

    const livePlusTeamPoints = calculateVerifiedStandings(teams, matches, pendingOnly, {
      includePending: true,
      teamPoints: [{ team_id: 'a', points: 10, verification_status: 'live' }],
    });
    const rowA = livePlusTeamPoints.find((r) => r.team_id === 'a')!;
    expect(rowA.played).toBe(2);
    expect(rowA.awarded_points).toBe(10);
    expect(rowA.standings_points).toBe(13);
  });

  it('enforces equipment transaction stock ledger math accurately', () => {
    const base = { total_quantity: 10, available_quantity: 10, damaged_quantity: 0, missing_quantity: 0 };

    const afterBorrow = computeUpdatedStock(base, 'borrow', 8);
    expect(afterBorrow.available_quantity).toBe(2);
    expect(afterBorrow.status).toBe('low_stock');

    expect(() => computeUpdatedStock(afterBorrow, 'borrow', 3)).toThrow();

    const afterReturn = computeUpdatedStock(afterBorrow, 'return', 6);
    expect(afterReturn.available_quantity).toBe(8);
    expect(afterReturn.status).toBe('available');

    const afterDamage = computeUpdatedStock(afterReturn, 'damage', 2);
    expect(afterDamage.available_quantity).toBe(6);
    expect(afterDamage.damaged_quantity).toBe(2);

    const afterRepair = computeUpdatedStock(afterDamage, 'repair', 2);
    expect(afterRepair.available_quantity).toBe(8);
    expect(afterRepair.damaged_quantity).toBe(0);

    const afterRestock = computeUpdatedStock(afterRepair, 'restock', 5);
    expect(afterRestock.total_quantity).toBe(15);
    expect(afterRestock.available_quantity).toBe(13);
  });

  it('detects schedule time range overlaps accurately', () => {
    expect(
      overlaps('2026-12-20T09:00:00Z', '2026-12-20T10:00:00Z', '2026-12-20T09:30:00Z', '2026-12-20T10:30:00Z')
    ).toBe(true);
    expect(
      overlaps('2026-12-20T09:00:00Z', '2026-12-20T10:00:00Z', '2026-12-20T10:00:00Z', '2026-12-20T11:00:00Z')
    ).toBe(false);
  });

  it('validates editable branding, facility reservations, maintenance, clearance & performance Zod schemas', () => {
    const branding = systemSettingsUpdateSchema.parse({
      school_name: 'ACLC College Sports',
      system_name: 'SMS',
      dashboard_header_label: 'SMS',
      login_heading: 'WELCOME',
      login_description: 'Sign in with school account',
      login_logo_url: 'https://example.com/logo.png',
    });
    expect(branding.dashboard_header_label).toBe('SMS');

    const resv = reservationCreateSchema.parse({
      venue_id: '11111111-1111-1111-1111-111111111111',
      title: 'Varsity Scrimmage',
      start_time: '2026-12-20T09:00:00Z',
      end_time: '2026-12-20T10:30:00Z',
    });
    expect(resv.purpose).toBe('Practice');

    const maint = maintenanceCreateSchema.parse({
      venue_id: '11111111-1111-1111-1111-111111111111',
      title: 'Court Polish',
      scheduled_start: '2026-12-21T08:00:00Z',
      scheduled_end: '2026-12-21T12:00:00Z',
    });
    expect(maint.status).toBe('scheduled');

    const clr = clearanceCreateSchema.parse({
      athlete_id: '22222222-2222-2222-2222-222222222222',
      assessment_date: '2026-12-14',
      return_to_play_status: 'cleared',
    });
    expect(clr.return_to_play_status).toBe('cleared');

    const perf = performanceCreateSchema.parse({
      athlete_id: '22222222-2222-2222-2222-222222222222',
      recorded_date: '2026-12-14',
      overall_rating: 9.2,
      stats: [{ stat_key: 'points', stat_label: 'Points', stat_value: 24, unit: 'pts' }],
    });
    expect(perf.stats).toHaveLength(1);
  });
});

describe('SC-SMS API, Live Supabase RBAC & E2E CRUD Verification', () => {
  const tokens: Record<string, string> = {};

  beforeAll(async () => {
    if (!isSupabaseConfigured()) return;
    const sb = getAuthSupabase();
    const accounts: Array<[string, string, string]> = [
      ['sports_coordinator', 'coordinator@sportsportal.com', 'Password123!'],
      ['coach', 'coach@sportsportal.com', 'Password123!'],
      ['student_athlete', 'athlete@sportsportal.com', 'Password123!'],
      ['referee', 'referee@sportsportal.com', 'Password123!'],
      ['equipment_manager', 'equipment@sportsportal.com', 'Password123!'],
      ['medical_staff', 'medical@sportsportal.com', 'Password123!'],
    ];

    if (process.env.TEST_ADMIN_EMAIL && process.env.TEST_ADMIN_PASSWORD) {
      accounts.push(['super_admin', process.env.TEST_ADMIN_EMAIL, process.env.TEST_ADMIN_PASSWORD]);
    }

    for (const [role, email, password] of accounts) {
      const { data } = await sb.auth.signInWithPassword({ email, password });
      if (data.session?.access_token) {
        tokens[role] = data.session.access_token;
      }
    }
  }, 30000);

  it('returns healthy status from GET /api/health, public branding from GET /api/auth/branding, and blocks unauthenticated protected routes', async () => {
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');
    expect(health.body.supabase_configured).toBe(true);
    if (isSupabaseConfigured()) {
      expect(health.body.database_connected).toBe(true);
    }

    const branding = await request(app).get('/api/auth/branding');
    expect(branding.status).toBe(200);
    expect(typeof branding.body.login_heading).toBe('string');
    expect(typeof branding.body.login_description).toBe('string');
    expect(typeof branding.body.dashboard_header_label).toBe('string');

    const unauth = await request(app).get('/api/athletes');
    expect(unauth.status).toBe(401);

    const medUnauth = await request(app).get('/api/medical/injuries');
    expect(medUnauth.status).toBe(401);
  });

  it('resolves usernames via POST /api/auth/resolve-login including single admin alias and jhunnelsaren10', async () => {
    if (!isSupabaseConfigured()) return;
    const res = await request(app).post('/api/auth/resolve-login').send({ identifier: 'coordinator' });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe('coordinator@sportsportal.com');

    const adm = await request(app).post('/api/auth/resolve-login').send({ identifier: 'jhunnelsaren10' });
    expect(adm.status).toBe(200);
    expect(adm.body.email).toBe('jhunnelsaren10@gmail.com');

    const admAlias = await request(app).post('/api/auth/resolve-login').send({ identifier: 'admin' });
    expect(admAlias.status).toBe(200);
    expect(admAlias.body.email).toBe('jhunnelsaren10@gmail.com');
  });

  it('returns canonical role, active academic year setting, and live dashboard telemetry', async (ctx) => {
    const token = tokens.sports_coordinator;
    if (!token) return ctx.skip();

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe('sports_coordinator');
    expect(Array.isArray(me.body.user.permissions)).toBe(true);

    const settingsRes = await request(app).get('/api/settings').set('Authorization', `Bearer ${token}`);
    expect(settingsRes.status).toBe(200);
    expect(settingsRes.body.academic_year).toBeTruthy();

    const dash = await request(app).get('/api/dashboard/summary').set('Authorization', `Bearer ${token}`);
    expect(dash.status).toBe(200);
    expect(dash.body.kpis).toBeDefined();
    expect(typeof dash.body.kpis.totalTeams).toBe('number');
    expect(Array.isArray(dash.body.charts.entityOverview)).toBe(true);
    expect(Array.isArray(dash.body.charts.teamsBySport)).toBe(true);
    expect(Array.isArray(dash.body.charts.matchesByStatus)).toBe(true);
    expect(Array.isArray(dash.body.charts.activityTrend)).toBe(true);
    expect(Array.isArray(dash.body.charts.attendanceBreakdown)).toBe(true);
    expect(Array.isArray(dash.body.charts.equipmentBreakdown)).toBe(true);
    expect(Array.isArray(dash.body.charts.athletesByStatus)).toBe(true);
  });

  it('enforces strict 7-role RBAC across API & RLS layers especially isolating Medical Records', async (ctx) => {
    if (!tokens.sports_coordinator || !tokens.medical_staff || !tokens.coach) return ctx.skip();

    const medRes = await request(app).get('/api/medical/injuries').set('Authorization', `Bearer ${tokens.medical_staff}`);
    expect(medRes.status).toBe(200);

    for (const role of ['sports_coordinator', 'coach', 'student_athlete', 'referee', 'equipment_manager']) {
      if (!tokens[role]) continue;
      const res = await request(app).get('/api/medical/injuries').set('Authorization', `Bearer ${tokens[role]}`);
      expect(res.status).toBe(403);
    }

    const athleteWrite = await request(app)
      .post('/api/athletes')
      .set('Authorization', `Bearer ${tokens.student_athlete}`)
      .send({ student_id_number: 'BLOCK-1', first_name: 'Blocked', last_name: 'Test' });
    expect(athleteWrite.status).toBe(403);

    const coachEquip = await request(app)
      .post('/api/equipment')
      .set('Authorization', `Bearer ${tokens.coach}`)
      .send({ name: 'Should Fail', total_quantity: 5, category: 'Game Balls' });
    expect(coachEquip.status).toBe(403);

    const refereeVerify = await request(app)
      .post('/api/matches/00000000-0000-0000-0000-000000000000/verify')
      .set('Authorization', `Bearer ${tokens.referee}`)
      .send({ decision: 'verified' });
    expect(refereeVerify.status).toBe(403);

    const coordAudit = await request(app)
      .get('/api/audit-logs')
      .set('Authorization', `Bearer ${tokens.sports_coordinator}`);
    expect(coordAudit.status).toBe(403);

    for (const restrictedRole of ['student_athlete', 'referee'] as const) {
      if (!tokens[restrictedRole]) continue;
      for (const path of ['/api/athletes', '/api/coaches', '/api/attendance/summary', '/api/performance']) {
        const denied = await request(app).get(path).set('Authorization', `Bearer ${tokens[restrictedRole]}`);
        expect(denied.status).toBe(403);
      }
    }
  });

  it('executes full live Coordinator CRUD, Event Workspace, Team Logos, Scorekeeper Team Points & Quick Scoring, Self Profile & cleans up', async (ctx) => {
    if (!tokens.sports_coordinator || !tokens.medical_staff || !tokens.equipment_manager || !tokens.referee) {
      return ctx.skip();
    }

    const coordDb = getScopedSupabase(tokens.sports_coordinator);
    const medDb = getScopedSupabase(tokens.medical_staff);
    const eqDb = getScopedSupabase(tokens.equipment_manager);
    const athDb = tokens.student_athlete ? getScopedSupabase(tokens.student_athlete) : null;
    const suffix = Date.now();
    let createdAthleteId: string | null = null;
    let createdSportId: string | null = null;
    let createdSport2Id: string | null = null;
    let createdTournamentId: string | null = null;
    let createdTeamId: string | null = null;
    let createdTeam2Id: string | null = null;
    let createdTeamPointId: string | null = null;
    let createdQuickMatchId: string | null = null;
    let createdEquipId: string | null = null;
    let createdAnnouncementId: string | null = null;
    let createdInjuryId: string | null = null;
    let selfCreatedAthleteId: string | null = null;
    let priorAthleteProfile: { full_name?: string | null; avatar_url?: string | null } | null = null;
    let athleteUserId: string | null = null;

    try {
      // 1. Sports Coordinator creates two Sport Categories
      const spRes = await request(app)
        .post('/api/sports')
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({
          name: `Audit Test Sport ${suffix}`,
          category: 'team_ball_net',
          participant_type: 'team',
          scoring_type: 'points',
          min_players: 5,
          max_players: 12,
        });
      expect(spRes.status).toBe(201);
      createdSportId = spRes.body.id;

      const sp2Res = await request(app)
        .post('/api/sports')
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({
          name: `Audit Second Sport ${suffix}`,
          category: 'team_ball_net',
          participant_type: 'team',
          scoring_type: 'sets',
          min_players: 6,
          max_players: 14,
        });
      expect(sp2Res.status).toBe(201);
      createdSport2Id = sp2Res.body.id;

      // 2. Sports Coordinator creates a Tournament linked to sport, adds 2nd sport & queries Event Workspace
      const trRes = await request(app)
        .post('/api/tournaments')
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({
          name: `Audit Tournament ${suffix}`,
          season: '2026-2027',
          category_name: 'Collegiate',
          format: 'SINGLE_ELIMINATION',
          start_date: '2026-12-20',
          end_date: '2026-12-25',
          status: 'upcoming',
          included_sport_ids: [createdSportId],
        });
      expect(trRes.status).toBe(201);
      createdTournamentId = trRes.body.id;

      const addSportRes = await request(app)
        .post(`/api/tournaments/${createdTournamentId}/sports`)
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({ sport_id: createdSport2Id, bracket_format: 'ROUND_ROBIN' });
      expect(addSportRes.status).toBe(201);

      const testLogoUrl = `https://znmttolxnbmujftedhqy.supabase.co/storage/v1/object/public/sports-media/teams/audit-${suffix}.png`;
      const teamRes = await request(app)
        .post('/api/teams')
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({
          tournament_id: createdTournamentId,
          sport_id: createdSportId,
          name: `Audit Eagles ${suffix}`,
          short_code: 'AEAG',
          division: 'Open',
          color_hex: '#142B4A',
          logo_url: testLogoUrl,
        });
      expect(teamRes.status).toBe(201);
      expect(teamRes.body.logo_url).toBe(testLogoUrl);
      createdTeamId = teamRes.body.id;

      const team2Res = await request(app)
        .post('/api/teams')
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({
          tournament_id: createdTournamentId,
          sport_id: createdSportId,
          name: `Audit Wolves ${suffix}`,
          short_code: 'AWLV',
          division: 'Open',
          color_hex: '#2563EB',
        });
      expect(team2Res.status).toBe(201);
      createdTeam2Id = team2Res.body.id;

      // Scorekeeper records Quick Match Score AND adds/updates Team Points -> appears immediately in Standings!
      const qmRes = await request(app)
        .post('/api/matches/quick-score')
        .set('Authorization', `Bearer ${tokens.referee}`)
        .send({
          tournament_id: createdTournamentId,
          sport_id: createdSportId,
          team_a_id: createdTeamId,
          team_b_id: createdTeam2Id,
          team_a_score: 90,
          team_b_score: 82,
          bracket_slot: `QM-${suffix}`,
        });
      expect(qmRes.status).toBe(201);
      createdQuickMatchId = qmRes.body.match.id;

      const tpAdd = await request(app)
        .post('/api/team-points')
        .set('Authorization', `Bearer ${tokens.referee}`)
        .send({
          tournament_id: createdTournamentId,
          sport_id: createdSportId,
          team_id: createdTeamId,
          points: 7,
          category: 'Bonus Points',
          notes: `Audit Bonus ${suffix}`,
        });
      expect(tpAdd.status).toBe(201);
      createdTeamPointId = tpAdd.body.id;

      const tpUpd = await request(app)
        .patch(`/api/team-points/${createdTeamPointId}`)
        .set('Authorization', `Bearer ${tokens.referee}`)
        .send({ points: 10 });
      expect(tpUpd.status).toBe(200);
      expect(tpUpd.body.points).toBe(10);

      const wsRes = await request(app)
        .get(`/api/tournaments/${createdTournamentId}/workspace`)
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`);
      expect(wsRes.status).toBe(200);
      expect(wsRes.body.tournament.id).toBe(createdTournamentId);
      expect(wsRes.body.includedSports).toHaveLength(2);
      expect(wsRes.body.teams.some((t: { id: string; logo_url?: string | null }) => t.id === createdTeamId && t.logo_url === testLogoUrl)).toBe(true);

      const standingsRes = await request(app)
        .get(`/api/standings?tournament_id=${createdTournamentId}&sport_id=${createdSportId}`)
        .set('Authorization', `Bearer ${tokens.student_athlete || tokens.sports_coordinator}`);
      expect(standingsRes.status).toBe(200);
      const eaglesRow = standingsRes.body.find((s: { team_id: string }) => s.team_id === createdTeamId);
      expect(eaglesRow).toBeDefined();
      expect(eaglesRow.logo_url).toBe(testLogoUrl);
      expect(eaglesRow.awarded_points).toBe(10);
      expect(eaglesRow.wins).toBe(1);
      expect(eaglesRow.standings_points).toBe(12);

      // Coordinator/Admin can clear score, delete team point, delete match cleanly
      const delPt = await request(app)
        .delete(`/api/team-points/${createdTeamPointId}`)
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`);
      expect(delPt.status).toBe(204);
      createdTeamPointId = null;

      const delMatchRes = await request(app)
        .delete(`/api/matches/${createdQuickMatchId}/result`)
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`);
      expect(delMatchRes.status).toBe(204);

      const delMatch = await request(app)
        .delete(`/api/schedules/${createdQuickMatchId}?permanent=true`)
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`);
      expect(delMatch.status).toBe(204);
      createdQuickMatchId = null;

      // 3. Coordinator registers Athlete & checks duplicate Student ID rejection (409)
      const sid = `AUD-${suffix}`;
      const athRes = await request(app)
        .post('/api/athletes')
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({
          student_id_number: sid,
          first_name: 'Audit',
          last_name: 'Athlete',
          primary_sport_id: createdSportId,
        });
      expect(athRes.status).toBe(201);
      createdAthleteId = athRes.body.id;

      const dupRes = await request(app)
        .post('/api/athletes')
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({ student_id_number: sid, first_name: 'Dup', last_name: 'Entry' });
      expect(dupRes.status).toBe(409);

      // 4. Coach can view Athlete details, while Referee & other Student-Athlete are blocked (403)
      const athDetailCoach = await request(app)
        .get(`/api/athletes/${createdAthleteId}`)
        .set('Authorization', `Bearer ${tokens.coach}`);
      expect(athDetailCoach.status).toBe(200);
      expect(athDetailCoach.body.athlete.full_name).toBe('Audit Athlete');

      const athDetailRef = await request(app)
        .get(`/api/athletes/${createdAthleteId}`)
        .set('Authorization', `Bearer ${tokens.referee}`);
      expect(athDetailRef.status).toBe(403);

      if (tokens.student_athlete) {
        const athDetailOtherAth = await request(app)
          .get(`/api/athletes/${createdAthleteId}`)
          .set('Authorization', `Bearer ${tokens.student_athlete}`);
        expect(athDetailOtherAth.status).toBe(403);

        const meBefore = await request(app)
          .get('/api/athletes/me/profile')
          .set('Authorization', `Bearer ${tokens.student_athlete}`);
        expect(meBefore.status).toBe(200);
        athleteUserId = meBefore.body.profile?.id || null;
        priorAthleteProfile = meBefore.body.profile
          ? { full_name: meBefore.body.profile.full_name, avatar_url: meBefore.body.profile.avatar_url }
          : null;
        const hadPriorAthleteRow = Boolean(meBefore.body.athlete?.id);

        const meUpdate = await request(app)
          .put('/api/athletes/me/profile')
          .set('Authorization', `Bearer ${tokens.student_athlete}`)
          .send({
            student_id_number: hadPriorAthleteRow ? meBefore.body.athlete.student_id_number : `SELF-${suffix}`,
            first_name: hadPriorAthleteRow ? meBefore.body.athlete.first_name : 'Self',
            last_name: hadPriorAthleteRow ? meBefore.body.athlete.last_name : `Audit${suffix}`,
            gender: 'Open',
            course: 'BSIT',
            photo_url: testLogoUrl,
          });
        expect(meUpdate.status).toBe(200);
        expect(meUpdate.body.athlete.photo_url).toBe(testLogoUrl);
        if (!hadPriorAthleteRow) {
          selfCreatedAthleteId = meUpdate.body.athlete.id;
        }
      }

      // 5. Medical Staff logs Injury + Updates Injury Status via PATCH
      const injRes = await request(app)
        .post('/api/medical/injuries')
        .set('Authorization', `Bearer ${tokens.medical_staff}`)
        .send({
          athlete_id: createdAthleteId,
          injury_date: '2026-12-13',
          injury_type: 'Audit Minor Sprain',
          severity: 'minor',
          description: 'Audit test clinical note',
        });
      expect(injRes.status).toBe(201);
      createdInjuryId = injRes.body.id;

      const injPatch = await request(app)
        .patch(`/api/medical/injuries/${createdInjuryId}`)
        .set('Authorization', `Bearer ${tokens.medical_staff}`)
        .send({ status: 'recovered' });
      expect(injPatch.status).toBe(200);
      expect(injPatch.body.status).toBe('recovered');

      // 6. Equipment Manager registers Equipment & executes Borrow + Return transactions
      const eqRes = await request(app)
        .post('/api/equipment')
        .set('Authorization', `Bearer ${tokens.equipment_manager}`)
        .send({ name: `Audit Ball ${suffix}`, category: 'Game Balls', total_quantity: 5 });
      expect(eqRes.status).toBe(201);
      createdEquipId = eqRes.body.id;

      const txBorrow = await request(app)
        .post(`/api/equipment/${createdEquipId}/transactions`)
        .set('Authorization', `Bearer ${tokens.equipment_manager}`)
        .send({ transaction_type: 'borrow', quantity: 2, borrower_name: 'Audit Coach' });
      expect(txBorrow.status).toBe(201);
      expect(txBorrow.body.equipment.available_quantity).toBe(3);

      // 7. Coordinator publishes announcement -> verifies live notification fan-out reaches athlete inbox!
      const annRes = await request(app)
        .post('/api/announcements')
        .set('Authorization', `Bearer ${tokens.sports_coordinator}`)
        .send({
          title: `Audit Notice ${suffix}`,
          body: 'Integration test notification delivery check',
          target_role: 'student_athlete',
        });
      expect(annRes.status).toBe(201);
      createdAnnouncementId = annRes.body.id;

      const inboxRes = await request(app)
        .get('/api/notifications')
        .set('Authorization', `Bearer ${tokens.student_athlete}`);
      expect(inboxRes.status).toBe(200);
      expect(inboxRes.body.some((n: { title: string }) => n.title === `Audit Notice ${suffix}`)).toBe(true);
    } finally {
      // Clean up all temporary test entities completely via RLS-authorized role clients
      if (createdTeamPointId) {
        await coordDb.from('team_points').delete().eq('id', createdTeamPointId);
      }
      if (createdQuickMatchId) {
        await coordDb.from('match_results').delete().eq('match_id', createdQuickMatchId);
        await coordDb.from('game_schedules').delete().eq('match_id', createdQuickMatchId);
        await coordDb.from('matches').delete().eq('id', createdQuickMatchId);
      }
      if (selfCreatedAthleteId) {
        await coordDb.from('athletes').delete().eq('id', selfCreatedAthleteId);
      }
      await coordDb.from('students').delete().eq('student_id_number', `SELF-${suffix}`);
      if (athleteUserId && priorAthleteProfile && athDb) {
        await athDb
          .from('profiles')
          .update({
            full_name: priorAthleteProfile.full_name || 'Student Athlete',
            avatar_url: priorAthleteProfile.avatar_url || null,
          })
          .eq('id', athleteUserId);
      }
      if (createdAnnouncementId) {
        if (athDb && athleteUserId) {
          await athDb.from('notifications').delete().eq('announcement_id', createdAnnouncementId).eq('recipient_id', athleteUserId);
        }
        await coordDb.from('announcements').delete().eq('id', createdAnnouncementId);
      }
      if (createdInjuryId) await medDb.from('injury_records').delete().eq('id', createdInjuryId);
      if (createdEquipId) {
        await eqDb.from('equipment').delete().eq('id', createdEquipId);
      }
      if (createdAthleteId) {
        await coordDb.from('athletes').delete().eq('id', createdAthleteId);
      }
      await coordDb.from('students').delete().eq('student_id_number', `AUD-${suffix}`);
      for (const tid of [createdTeamId, createdTeam2Id]) {
        if (tid) {
          await coordDb.from('tournament_teams').delete().eq('team_id', tid);
          await coordDb.from('teams').delete().eq('id', tid);
        }
      }
      if (createdTournamentId) {
        await coordDb.from('event_sports').delete().eq('event_id', createdTournamentId);
        await coordDb.from('tournaments').delete().eq('id', createdTournamentId);
      }
      if (createdSportId) await coordDb.from('sports').delete().eq('id', createdSportId);
      if (createdSport2Id) await coordDb.from('sports').delete().eq('id', createdSport2Id);
    }
  }, 35000);

  it('allows any authenticated user role to view and update profile photo via GET/PUT /api/auth/profile and restores cleanly', async (ctx) => {
    if (!isSupabaseConfigured() || !tokens.referee || !tokens.coach) return ctx.skip();

    const testAvatarUrl = 'https://znmttolxnbmujftedhqy.supabase.co/storage/v1/object/public/sports-media/avatars/test-avatar.png';
    const refBefore = await request(app).get('/api/auth/profile').set('Authorization', `Bearer ${tokens.referee}`);
    expect(refBefore.status).toBe(200);
    const prevName = refBefore.body.profile?.full_name || 'Scorekeeper';
    const prevAvatar = refBefore.body.profile?.avatar_url ?? null;

    try {
      const updated = await request(app)
        .put('/api/auth/profile')
        .set('Authorization', `Bearer ${tokens.referee}`)
        .send({ full_name: `${prevName}`, avatar_url: testAvatarUrl });
      expect(updated.status).toBe(200);
      expect(updated.body.profile.avatar_url).toBe(testAvatarUrl);

      const meAfter = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokens.referee}`);
      expect(meAfter.status).toBe(200);
      expect(meAfter.body.user.avatarUrl).toBe(testAvatarUrl);

      const coachProfile = await request(app).get('/api/auth/profile').set('Authorization', `Bearer ${tokens.coach}`);
      expect(coachProfile.status).toBe(200);
      expect(coachProfile.body.profile.role).toBe('coach');
    } finally {
      await request(app)
        .put('/api/auth/profile')
        .set('Authorization', `Bearer ${tokens.referee}`)
        .send({ full_name: prevName, avatar_url: prevAvatar });
    }
  }, 15000);

  it('allows athletes, referees, equipment & medical staff to view schedules cleanly and masks official PII, plus tests category & official update/delete CRUD', async (ctx) => {
    if (!isSupabaseConfigured() || !tokens.student_athlete || !tokens.equipment_manager || !tokens.sports_coordinator) {
      return ctx.skip();
    }

    for (const viewerRole of ['student_athlete', 'referee', 'equipment_manager', 'medical_staff'] as const) {
      if (!tokens[viewerRole]) continue;
      const g = await request(app).get('/api/schedules').set('Authorization', `Bearer ${tokens[viewerRole]}`);
      expect(g.status).toBe(200);
      expect(Array.isArray(g.body)).toBe(true);
      const t = await request(app).get('/api/training-sessions').set('Authorization', `Bearer ${tokens[viewerRole]}`);
      expect(t.status).toBe(200);
      const o = await request(app).get('/api/officials').set('Authorization', `Bearer ${tokens[viewerRole]}`);
      expect(o.status).toBe(200);
      for (const row of o.body as Array<{ email: string | null; phone: string | null }>) {
        expect(row.email).toBeNull();
        expect(row.phone).toBeNull();
      }
    }

    // Verify Equipment Category Create -> Update -> Delete CRUD + clean teardown
    const catName = `AuditCat-${Date.now()}`;
    let catId: string | null = null;
    try {
      const catAdd = await request(app)
        .post('/api/equipment/categories')
        .set('Authorization', `Bearer ${tokens.equipment_manager}`)
        .send({ name: catName, description: 'Temp category' });
      expect(catAdd.status).toBe(201);
      catId = catAdd.body.id;

      const catPatch = await request(app)
        .patch(`/api/equipment/categories/${catId}`)
        .set('Authorization', `Bearer ${tokens.equipment_manager}`)
        .send({ name: `${catName}-Updated` });
      expect(catPatch.status).toBe(200);
      expect(catPatch.body.name).toBe(`${catName}-Updated`);

      const catDel = await request(app)
        .delete(`/api/equipment/categories/${catId}`)
        .set('Authorization', `Bearer ${tokens.equipment_manager}`);
      expect(catDel.status).toBe(204);
      catId = null;
    } finally {
      if (catId) {
        await request(app)
          .delete(`/api/equipment/categories/${catId}`)
          .set('Authorization', `Bearer ${tokens.equipment_manager}`);
      }
    }
  }, 20000);
});
