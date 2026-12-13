import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { calculateVerifiedStandings } from '../services/bracketService.js';
import {
  matchResultSubmitSchema,
  quickMatchScoreSchema,
  teamPointCreateSchema,
  teamPointUpdateSchema,
} from '../validators/schemas.js';

export const resultsRouter = Router();

// Admin/Coordinator or Scorekeeper records a quick match score between two event teams directly
resultsRouter.post(
  '/matches/quick-score',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'referee'),
  asyncHandler(async (req, res) => {
    const parsed = quickMatchScoreSchema.parse(req.body);
    if (parsed.team_a_id === parsed.team_b_id) {
      throw new AppError(400, 'Team A and Team B must be different teams.');
    }
    const db = req.db!;
    const isRefereeOnly = req.user!.role === 'referee';
    const nextVerifyStatus = isRefereeOnly ? 'pending' : 'verified';

    let winnerId: string | null = null;
    if (!parsed.is_draw) {
      if (parsed.team_a_score > parsed.team_b_score) winnerId = parsed.team_a_id;
      else if (parsed.team_b_score > parsed.team_a_score) winnerId = parsed.team_b_id;
    }

    const now = new Date();
    const startIso = now.toISOString();
    const endIso = new Date(now.getTime() + 60 * 60_000).toISOString();

    const { data: match, error: mErr } = await db
      .from('matches')
      .insert({
        tournament_id: parsed.tournament_id,
        sport_id: parsed.sport_id,
        team_a_id: parsed.team_a_id,
        team_b_id: parsed.team_b_id,
        bracket_slot: parsed.bracket_slot || 'Quick Match',
        division: 'Open',
        match_format: 'round_robin',
        round_number: 1,
        match_number: 1,
        scheduled_start: startIso,
        scheduled_end: endIso,
        status: nextVerifyStatus === 'verified' ? 'completed' : 'live',
        verification_status: nextVerifyStatus === 'verified' ? 'verified' : 'pending_verification',
        winner_team_id: parsed.is_draw ? null : winnerId,
        is_draw: parsed.is_draw,
        score_details: {
          team_a_total: parsed.team_a_score,
          team_b_total: parsed.team_b_score,
          pending_verification: nextVerifyStatus !== 'verified',
        },
        updated_by: req.user!.id,
      })
      .select()
      .single();
    if (mErr) throw mErr;

    const { data: resultRow, error: rErr } = await db
      .from('match_results')
      .upsert(
        {
          match_id: match.id,
          team_a_score: parsed.team_a_score,
          team_b_score: parsed.team_b_score,
          winner_team_id: parsed.is_draw ? null : winnerId,
          is_draw: parsed.is_draw,
          period_breakdown: {},
          verification_status: nextVerifyStatus,
          submitted_by: req.user!.id,
          submitted_at: startIso,
          verified_by: nextVerifyStatus === 'verified' ? req.user!.id : null,
          verified_at: nextVerifyStatus === 'verified' ? startIso : null,
          remarks: parsed.remarks || null,
        },
        { onConflict: 'match_id' }
      )
      .select()
      .single();
    if (rErr) throw rErr;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'results',
      actionType: 'QUICK_SCORE',
      entityTable: 'match_results',
      entityId: resultRow.id,
      summary: `Recorded quick match score (${parsed.team_a_score}-${parsed.team_b_score}, status=${nextVerifyStatus})`,
    });

    res.status(201).json({ match, result: resultRow });
  })
);

// Referees/Scorekeepers & Admin/Coordinators submit or update match scores
resultsRouter.post(
  '/matches/:id/result',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'referee'),
  asyncHandler(async (req, res) => {
    const parsed = matchResultSubmitSchema.parse(req.body);
    const db = req.db!;
    const { data: match } = await db.from('matches').select('*').eq('id', req.params.id).single();
    if (!match) throw new AppError(404, 'Match not found.');

    let winnerId: string | null = parsed.winner_team_id || null;
    if (!parsed.is_draw && !winnerId && match.team_a_id && match.team_b_id) {
      if (parsed.team_a_score > parsed.team_b_score) winnerId = match.team_a_id;
      else if (parsed.team_b_score > parsed.team_a_score) winnerId = match.team_b_id;
    }

    const isRefereeOnly = req.user!.role === 'referee';
    const nextVerifyStatus = isRefereeOnly ? 'pending' : (req.body.auto_verify === false ? 'pending' : 'verified');

    const { data: resultRow, error } = await db
      .from('match_results')
      .upsert(
        {
          match_id: match.id,
          team_a_score: parsed.team_a_score,
          team_b_score: parsed.team_b_score,
          winner_team_id: parsed.is_draw ? null : winnerId,
          is_draw: parsed.is_draw,
          period_breakdown: parsed.period_breakdown,
          verification_status: nextVerifyStatus,
          submitted_by: req.user!.id,
          submitted_at: new Date().toISOString(),
          verified_by: nextVerifyStatus === 'verified' ? req.user!.id : null,
          verified_at: nextVerifyStatus === 'verified' ? new Date().toISOString() : null,
          remarks: parsed.remarks || null,
        },
        { onConflict: 'match_id' }
      )
      .select()
      .single();
    if (error) throw error;

    await db
      .from('matches')
      .update({
        status: nextVerifyStatus === 'verified' ? 'completed' : 'live',
        verification_status: nextVerifyStatus === 'verified' ? 'verified' : 'pending_verification',
        winner_team_id: parsed.is_draw ? null : winnerId,
        is_draw: parsed.is_draw,
        score_details: {
          ...parsed.period_breakdown,
          team_a_total: parsed.team_a_score,
          team_b_total: parsed.team_b_score,
          pending_verification: nextVerifyStatus !== 'verified',
        },
        updated_by: req.user!.id,
      })
      .eq('id', match.id);

    if (nextVerifyStatus === 'verified' && winnerId && match.next_match_id && match.next_match_slot) {
      await db
        .from('matches')
        .update({ [`${match.next_match_slot}_id`]: winnerId })
        .eq('id', match.next_match_id);
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'results',
      actionType: 'SUBMIT_RESULT',
      entityTable: 'match_results',
      entityId: resultRow.id,
      summary: `Submitted match score (${parsed.team_a_score} - ${parsed.team_b_score}, status=${nextVerifyStatus})`,
    });

    res.status(201).json(resultRow);
  })
);

// Admin/Coordinator deletes/resets a match result
resultsRouter.delete(
  '/matches/:id/result',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    await db.from('match_results').delete().eq('match_id', req.params.id);
    await db
      .from('matches')
      .update({
        status: 'scheduled',
        verification_status: 'unverified',
        winner_team_id: null,
        is_draw: false,
        score_details: {},
        verified_by: null,
        verified_at: null,
      })
      .eq('id', req.params.id);

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'results',
      actionType: 'DELETE_RESULT',
      entityTable: 'match_results',
      entityId: req.params.id,
      summary: `Cleared match score for match ${req.params.id}`,
    });
    res.status(204).send();
  })
);

// Sports Coordinator / Super Admin verifies submitted match results & publishes official standings + bracket advancement
resultsRouter.post(
  '/matches/:id/verify',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { decision = 'verified', remarks } = req.body as { decision?: 'verified' | 'disputed'; remarks?: string };
    const { data: match } = await db.from('matches').select('*').eq('id', req.params.id).single();
    if (!match) throw new AppError(404, 'Match not found.');

    const { data: resultRow } = await db
      .from('match_results')
      .select('*')
      .eq('match_id', match.id)
      .maybeSingle();
    if (!resultRow) throw new AppError(400, 'No submitted score found to verify.');

    const nowIso = new Date().toISOString();
    const { data: updatedResult, error } = await db
      .from('match_results')
      .update({
        verification_status: decision,
        verified_by: req.user!.id,
        verified_at: nowIso,
        remarks: remarks || resultRow.remarks,
      })
      .eq('id', resultRow.id)
      .select()
      .single();
    if (error) throw error;

    await db
      .from('matches')
      .update({
        status: decision === 'verified' ? 'completed' : 'live',
        verification_status: decision,
        verified_by: req.user!.id,
        verified_at: nowIso,
        winner_team_id: decision === 'verified' ? resultRow.winner_team_id : null,
        is_draw: decision === 'verified' ? resultRow.is_draw : false,
        score_details: {
          ...(match.score_details || {}),
          team_a_total: resultRow.team_a_score,
          team_b_total: resultRow.team_b_score,
          pending_verification: decision !== 'verified',
        },
      })
      .eq('id', match.id);

    if (decision === 'verified' && resultRow.winner_team_id && match.next_match_id && match.next_match_slot) {
      await db
        .from('matches')
        .update({ [`${match.next_match_slot}_id`]: resultRow.winner_team_id })
        .eq('id', match.next_match_id);
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'results',
      actionType: decision === 'verified' ? 'VERIFY_RESULT' : 'DISPUTE_RESULT',
      entityTable: 'match_results',
      entityId: updatedResult.id,
      summary: `Coordinator marked match result ${decision} (${resultRow.team_a_score}-${resultRow.team_b_score})`,
    });

    res.json(updatedResult);
  })
);

/* ==================== DIRECT TEAM & SPORT POINTS ==================== */
resultsRouter.get(
  '/team-points',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    let q = db
      .from('team_points')
      .select('*, teams(id,name,short_code,logo_url,color_hex), sports(id,name), tournaments(id,name)')
      .order('created_at', { ascending: false });
    if (req.query.tournament_id) q = q.eq('tournament_id', String(req.query.tournament_id));
    if (req.query.sport_id) q = q.eq('sport_id', String(req.query.sport_id));
    if (req.query.team_id) q = q.eq('team_id', String(req.query.team_id));
    const { data, error } = await q;
    if (error) throw error;
    res.json(data || []);
  })
);

resultsRouter.post(
  '/team-points',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'referee'),
  asyncHandler(async (req, res) => {
    const parsed = teamPointCreateSchema.parse(req.body);
    const db = req.db!;
    const isAdminOrCoord = req.user!.role === 'super_admin' || req.user!.role === 'sports_coordinator';
    const nextStatus = isAdminOrCoord ? 'verified' : 'live';

    const { data, error } = await db
      .from('team_points')
      .insert({
        tournament_id: parsed.tournament_id,
        sport_id: parsed.sport_id,
        team_id: parsed.team_id,
        points: parsed.points,
        category: parsed.category,
        notes: parsed.notes || null,
        verification_status: nextStatus,
        awarded_by: req.user!.id,
        verified_by: isAdminOrCoord ? req.user!.id : null,
        verified_at: isAdminOrCoord ? new Date().toISOString() : null,
      })
      .select('*, teams(id,name,short_code,logo_url,color_hex), sports(id,name), tournaments(id,name)')
      .single();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'results',
      actionType: 'ADD_TEAM_POINTS',
      entityTable: 'team_points',
      entityId: data.id,
      summary: `Awarded ${parsed.points >= 0 ? `+${parsed.points}` : parsed.points} pts (${parsed.category}) to team ${data.teams?.name || parsed.team_id}`,
    });
    res.status(201).json(data);
  })
);

resultsRouter.patch(
  '/team-points/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'referee'),
  asyncHandler(async (req, res) => {
    const parsed = teamPointUpdateSchema.parse(req.body);
    const db = req.db!;
    const updates: Record<string, unknown> = { ...parsed };
    if (req.user!.role === 'referee' && parsed.verification_status === 'verified') {
      delete updates.verification_status;
    }
    if ((req.user!.role === 'super_admin' || req.user!.role === 'sports_coordinator') && parsed.verification_status === 'verified') {
      updates.verified_by = req.user!.id;
      updates.verified_at = new Date().toISOString();
    }
    const { data, error } = await db
      .from('team_points')
      .update(updates)
      .eq('id', req.params.id)
      .select('*, teams(id,name,short_code,logo_url,color_hex), sports(id,name), tournaments(id,name)')
      .single();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'results',
      actionType: 'UPDATE_TEAM_POINTS',
      entityTable: 'team_points',
      entityId: data.id,
      summary: `Updated team point entry (${data.points} pts)`,
    });
    res.json(data);
  })
);

resultsRouter.delete(
  '/team-points/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { error } = await db.from('team_points').delete().eq('id', req.params.id);
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'results',
      actionType: 'DELETE_TEAM_POINTS',
      entityTable: 'team_points',
      entityId: req.params.id,
      summary: `Deleted team point entry ${req.params.id}`,
    });
    res.status(204).send();
  })
);

// Live + Verified Standings per Sport / Tournament
resultsRouter.get(
  '/standings',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const sportId = String(req.query.sport_id || '');
    const tournamentId = String(req.query.tournament_id || '');

    let teamQ = db.from('teams').select('id,name,short_code,logo_url,color_hex,sport_id,tournament_id').eq('is_archived', false);
    let matchQ = db.from('matches').select('*').eq('is_archived', false);
    let tpQ = db.from('team_points').select('team_id,points,verification_status');
    if (sportId) {
      teamQ = teamQ.eq('sport_id', sportId);
      matchQ = matchQ.eq('sport_id', sportId);
      tpQ = tpQ.eq('sport_id', sportId);
    }
    if (tournamentId) {
      teamQ = teamQ.eq('tournament_id', tournamentId);
      matchQ = matchQ.eq('tournament_id', tournamentId);
      tpQ = tpQ.eq('tournament_id', tournamentId);
    }

    const [{ data: teams }, { data: matches }, { data: results }, { data: tpRows }] = await Promise.all([
      teamQ,
      matchQ,
      db.from('match_results').select('*'),
      tpQ,
    ]);

    const resMap = new Map(
      (results || []).map((r) => [
        r.match_id,
        {
          team_a_score: Number(r.team_a_score || 0),
          team_b_score: Number(r.team_b_score || 0),
          winner_team_id: r.winner_team_id,
          is_draw: Boolean(r.is_draw),
          verification_status: r.verification_status,
        },
      ])
    );

    const standings = calculateVerifiedStandings(teams || [], matches || [], resMap, {
      includePending: true,
      teamPoints: tpRows || [],
    });
    res.json(standings);
  })
);
