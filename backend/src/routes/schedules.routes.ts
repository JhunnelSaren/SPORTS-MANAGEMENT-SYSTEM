import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { checkScheduleConflicts } from '../services/conflictService.js';
import { scheduleCreateSchema, trainingCreateSchema } from '../validators/schemas.js';

export const schedulesRouter = Router();

/* ==================== OFFICIALS ==================== */
schedulesRouter.get(
  '/officials',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!
      .from('officials')
      .select('*')
      .eq('is_archived', false)
      .order('full_name');
    if (error) throw error;
    const isStaff = ['super_admin', 'sports_coordinator'].includes(req.user!.role);
    const sanitized = (data || []).map((o) =>
      isStaff ? o : { ...o, email: null, phone: null }
    );
    res.json(sanitized);
  })
);

schedulesRouter.post(
  '/officials',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { full_name, email, phone, license_number, specialization_sport_id, certification_level } = req.body;
    if (!full_name || String(full_name).trim().length < 2) {
      throw new AppError(400, 'Official full_name is required.');
    }
    const { data, error } = await db
      .from('officials')
      .insert({
        full_name: String(full_name).trim(),
        email: email || null,
        phone: phone || null,
        license_number: license_number || null,
        specialization_sport_id: specialization_sport_id || null,
        certification_level: certification_level || 'Regional',
      })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  })
);

schedulesRouter.patch(
  '/officials/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const { full_name, email, phone, license_number, specialization_sport_id, certification_level } = req.body;
    const patch: Record<string, unknown> = {};
    if (full_name !== undefined) {
      if (String(full_name).trim().length < 2) throw new AppError(400, 'Official full_name is required.');
      patch.full_name = String(full_name).trim();
    }
    if (email !== undefined) patch.email = email || null;
    if (phone !== undefined) patch.phone = phone || null;
    if (license_number !== undefined) patch.license_number = license_number || null;
    if (specialization_sport_id !== undefined) patch.specialization_sport_id = specialization_sport_id || null;
    if (certification_level !== undefined) patch.certification_level = certification_level || 'Regional';

    const { data, error } = await req.db!.from('officials').update(patch).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json(data);
  })
);

schedulesRouter.delete(
  '/officials/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    if (req.query.permanent === 'true' && req.user!.role === 'super_admin') {
      await db.from('match_officials').delete().eq('official_id', req.params.id);
      const { error } = await db.from('officials').delete().eq('id', req.params.id);
      if (error) throw error;
    } else {
      const { error } = await db.from('officials').update({ is_archived: true }).eq('id', req.params.id);
      if (error) throw error;
    }
    res.status(204).send();
  })
);

/* ==================== GAME SCHEDULES ==================== */
schedulesRouter.get(
  '/schedules',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: matches, error }, { data: teams }, { data: sports }, { data: venues }, { data: moRows }, { data: results }] =
      await Promise.all([
        db.from('matches').select('*').eq('is_archived', false).order('scheduled_start', { ascending: true }),
        db.from('teams').select('id,name,short_code,color_hex,logo_url'),
        db.from('sports').select('id,name,sport_code,scoring_type'),
        db.from('venues').select('id,name,location'),
        db.from('match_officials').select('match_id,official_id,role_title,officials(id,full_name)'),
        db.from('match_results').select('*'),
      ]);
    if (error) throw error;

    const teamMap = Object.fromEntries((teams || []).map((t) => [t.id, t]));
    const sportMap = Object.fromEntries((sports || []).map((s) => [s.id, s]));
    const venueMap = Object.fromEntries((venues || []).map((v) => [v.id, v]));
    const resMap = Object.fromEntries((results || []).map((r) => [r.match_id, r]));

    const rows = (matches || []).map((m) => ({
      ...m,
      sport: sportMap[m.sport_id] || null,
      venue: m.venue_id ? venueMap[m.venue_id] || null : null,
      team_a: m.team_a_id ? teamMap[m.team_a_id] || null : null,
      team_b: m.team_b_id ? teamMap[m.team_b_id] || null : null,
      officials: (moRows || []).filter((o) => o.match_id === m.id),
      result: resMap[m.id] || null,
    }));

    res.json(rows);
  })
);

schedulesRouter.post(
  '/schedules',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = scheduleCreateSchema.parse(req.body);
    if (new Date(parsed.scheduled_end) <= new Date(parsed.scheduled_start)) {
      throw new AppError(400, 'scheduled_end must be after scheduled_start.');
    }
    if (parsed.team_a_id && parsed.team_b_id && parsed.team_a_id === parsed.team_b_id) {
      throw new AppError(400, 'Team A and Team B cannot be the same team.');
    }

    const db = req.db!;
    const conflicts = await checkScheduleConflicts({
      db,
      venueId: parsed.venue_id,
      teamIds: [parsed.team_a_id, parsed.team_b_id].filter((x): x is string => Boolean(x)),
      officialIds: parsed.official_ids,
      startIso: parsed.scheduled_start,
      endIso: parsed.scheduled_end,
    });
    if (conflicts.length > 0) {
      throw new AppError(409, conflicts[0].reason, conflicts);
    }

    const { data: match, error } = await db
      .from('matches')
      .insert({
        tournament_id: parsed.tournament_id,
        sport_id: parsed.sport_id,
        venue_id: parsed.venue_id || null,
        division: parsed.division,
        match_format: parsed.match_format,
        round_number: parsed.round_number,
        match_number: parsed.match_number,
        bracket_slot: parsed.bracket_slot || null,
        team_a_id: parsed.team_a_id || null,
        team_b_id: parsed.team_b_id || null,
        scheduled_start: parsed.scheduled_start,
        scheduled_end: parsed.scheduled_end,
        status: 'scheduled',
        notes: parsed.notes || null,
      })
      .select()
      .single();
    if (error) throw error;

    await db.from('game_schedules').insert({
      match_id: match.id,
      venue_id: parsed.venue_id || null,
      scheduled_start: parsed.scheduled_start,
      scheduled_end: parsed.scheduled_end,
      status: 'scheduled',
      notes: parsed.notes || null,
    });

    if (parsed.official_ids.length > 0) {
      await db.from('match_officials').insert(
        parsed.official_ids.map((oid) => ({
          match_id: match.id,
          official_id: oid,
          role_title: 'Match Official',
        }))
      );
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'schedules',
      actionType: 'CREATE',
      entityTable: 'matches',
      entityId: match.id,
      summary: `Scheduled match ${match.bracket_slot || match.id}`,
    });
    res.status(201).json(match);
  })
);

schedulesRouter.patch(
  '/schedules/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data: current } = await db.from('matches').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Match not found.');

    const nextVenue = req.body.venue_id !== undefined ? req.body.venue_id : current.venue_id;
    const nextStart = req.body.scheduled_start || current.scheduled_start;
    const nextEnd = req.body.scheduled_end || current.scheduled_end;
    const nextA = req.body.team_a_id !== undefined ? req.body.team_a_id : current.team_a_id;
    const nextB = req.body.team_b_id !== undefined ? req.body.team_b_id : current.team_b_id;
    const nextStatus = req.body.status || current.status;
    const officialIds: string[] = Array.isArray(req.body.official_ids) ? req.body.official_ids : [];

    if (nextStatus !== 'cancelled') {
      if (new Date(nextEnd) <= new Date(nextStart)) {
        throw new AppError(400, 'scheduled_end must be after scheduled_start.');
      }
      const conflicts = await checkScheduleConflicts({
        db,
        venueId: nextVenue,
        teamIds: [nextA, nextB].filter((x): x is string => Boolean(x)),
        officialIds,
        startIso: nextStart,
        endIso: nextEnd,
        excludeMatchId: current.id,
      });
      if (conflicts.length > 0) {
        throw new AppError(409, conflicts[0].reason, conflicts);
      }
    }

    const updates: Record<string, unknown> = {
      venue_id: nextVenue || null,
      scheduled_start: nextStart,
      scheduled_end: nextEnd,
      team_a_id: nextA || null,
      team_b_id: nextB || null,
      status: nextStatus,
      bracket_slot: req.body.bracket_slot ?? current.bracket_slot,
      division: req.body.division ?? current.division,
      notes: req.body.notes !== undefined ? req.body.notes : current.notes,
    };

    const { data: updated, error } = await db
      .from('matches')
      .update(updates)
      .eq('id', current.id)
      .select()
      .single();
    if (error) throw error;

    await db
      .from('game_schedules')
      .upsert(
        {
          match_id: current.id,
          venue_id: nextVenue || null,
          scheduled_start: nextStart,
          scheduled_end: nextEnd,
          status: nextStatus === 'cancelled' ? 'cancelled' : 'rescheduled',
        },
        { onConflict: 'match_id' }
      );

    if (Array.isArray(req.body.official_ids)) {
      await db.from('match_officials').delete().eq('match_id', current.id);
      if (officialIds.length > 0) {
        await db.from('match_officials').insert(
          officialIds.map((oid) => ({ match_id: current.id, official_id: oid, role_title: 'Match Official' }))
        );
      }
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'schedules',
      actionType: 'UPDATE',
      entityTable: 'matches',
      entityId: current.id,
      summary: `Updated match schedule (${nextStatus})`,
    });
    res.json(updated);
  })
);

schedulesRouter.delete(
  '/schedules/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data: current } = await db.from('matches').select('*').eq('id', req.params.id).maybeSingle();
    if (!current) throw new AppError(404, 'Match not found.');
    const permanent = req.query.permanent === 'true';

    if (permanent) {
      await db.from('match_results').delete().eq('match_id', current.id);
      await db.from('match_officials').delete().eq('match_id', current.id);
      await db.from('game_schedules').delete().eq('match_id', current.id);
      const { error } = await db.from('matches').delete().eq('id', current.id);
      if (error) throw error;
    } else {
      await db.from('game_schedules').update({ status: 'cancelled' }).eq('match_id', current.id);
      const { error } = await db.from('matches').update({ is_archived: true, status: 'cancelled' }).eq('id', current.id);
      if (error) throw error;
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'schedules',
      actionType: permanent ? 'DELETE' : 'ARCHIVE',
      entityTable: 'matches',
      entityId: current.id,
      summary: `${permanent ? 'Deleted' : 'Archived'} match ${current.bracket_slot || current.id}`,
    });
    res.status(204).send();
  })
);

/* ==================== TRAINING SESSIONS ==================== */
schedulesRouter.get(
  '/training-sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: sessions, error }, { data: teams }, { data: coaches }, { data: venues }] =
      await Promise.all([
        db.from('training_sessions').select('*').eq('is_archived', false).order('start_time', { ascending: true }),
        db.from('teams').select('id,name,division'),
        db.from('coaches').select('id,full_name'),
        db.from('venues').select('id,name,location'),
      ]);
    if (error) throw error;

    const tMap = Object.fromEntries((teams || []).map((t) => [t.id, t]));
    const cMap = Object.fromEntries((coaches || []).map((c) => [c.id, c]));
    const vMap = Object.fromEntries((venues || []).map((v) => [v.id, v]));

    res.json(
      (sessions || []).map((s) => ({
        ...s,
        team_name: tMap[s.team_id]?.name || 'Team',
        coach_name: s.coach_id ? cMap[s.coach_id]?.full_name || null : null,
        venue_name: s.venue_id ? vMap[s.venue_id]?.name || null : null,
      }))
    );
  })
);

schedulesRouter.post(
  '/training-sessions',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const parsed = trainingCreateSchema.parse(req.body);
    if (new Date(parsed.end_time) <= new Date(parsed.start_time)) {
      throw new AppError(400, 'end_time must be after start_time.');
    }
    const db = req.db!;
    if (parsed.venue_id) {
      const conflicts = await checkScheduleConflicts({
        db,
        venueId: parsed.venue_id,
        startIso: parsed.start_time,
        endIso: parsed.end_time,
      });
      if (conflicts.length > 0) {
        throw new AppError(409, conflicts[0].reason, conflicts);
      }
    }

    const { data, error } = await db
      .from('training_sessions')
      .insert({
        ...parsed,
        created_by: req.user!.id,
      })
      .select()
      .single();
    if (error) throw error;
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'schedules',
      actionType: 'CREATE_TRAINING',
      entityTable: 'training_sessions',
      entityId: data.id,
      summary: `Created training session "${data.title}"`,
    });
    res.status(201).json(data);
  })
);

schedulesRouter.patch(
  '/training-sessions/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const parsed = trainingCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data: current } = await db.from('training_sessions').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Training session not found.');
    const nextStart = parsed.start_time || current.start_time;
    const nextEnd = parsed.end_time || current.end_time;
    const nextVenue = parsed.venue_id !== undefined ? parsed.venue_id : current.venue_id;
    const nextStatus = (req.body.status as string | undefined) || current.status;
    if (nextStatus !== 'cancelled') {
      if (new Date(nextEnd) <= new Date(nextStart)) {
        throw new AppError(400, 'end_time must be after start_time.');
      }
      if (nextVenue) {
        const conflicts = await checkScheduleConflicts({
          db,
          venueId: nextVenue,
          startIso: nextStart,
          endIso: nextEnd,
          excludeTrainingId: current.id,
        });
        if (conflicts.length > 0) {
          throw new AppError(409, conflicts[0].reason, conflicts);
        }
      }
    }
    const { data, error } = await db
      .from('training_sessions')
      .update({ ...parsed, ...(req.body.status ? { status: req.body.status } : {}) })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  })
);

schedulesRouter.delete(
  '/training-sessions/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    if (req.query.permanent === 'true' && req.user!.role === 'super_admin') {
      await db.from('attendance').delete().eq('training_session_id', req.params.id);
      const { error } = await db.from('training_sessions').delete().eq('id', req.params.id);
      if (error) throw error;
    } else {
      const { error } = await db.from('training_sessions').update({ is_archived: true }).eq('id', req.params.id);
      if (error) throw error;
    }
    res.status(204).send();
  })
);
