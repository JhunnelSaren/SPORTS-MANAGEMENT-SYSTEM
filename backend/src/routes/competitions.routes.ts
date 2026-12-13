import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import {
  generateDoubleEliminationSlots,
  generateRoundRobinSlots,
  generateSingleEliminationSlots,
} from '../services/bracketService.js';
import { eventCreateSchema, tournamentCreateSchema } from '../validators/schemas.js';

export const competitionsRouter = Router();

competitionsRouter.get(
  '/academic-years',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!
      .from('academic_years')
      .select('*')
      .eq('is_archived', false)
      .order('start_date', { ascending: false });
    if (error) throw error;
    res.json(data || []);
  })
);

competitionsRouter.post(
  '/academic-years',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const { name, semester, start_date, end_date, is_current } = req.body;
    const db = req.db!;
    if (is_current) {
      await db.from('academic_years').update({ is_current: false }).neq('id', '00000000-0000-0000-0000-000000000000');
    }
    const { data, error } = await db
      .from('academic_years')
      .insert({ name, semester, start_date, end_date, is_current: Boolean(is_current) })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  })
);

competitionsRouter.patch(
  '/academic-years/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { name, semester, start_date, end_date, is_current } = req.body as Record<string, unknown>;
    if (is_current === true) {
      await db.from('academic_years').update({ is_current: false }).neq('id', req.params.id);
    }
    const patch: Record<string, unknown> = {};
    if (name !== undefined) patch.name = String(name).trim();
    if (semester !== undefined) patch.semester = String(semester).trim();
    if (start_date !== undefined) patch.start_date = String(start_date);
    if (end_date !== undefined) patch.end_date = String(end_date);
    if (is_current !== undefined) patch.is_current = Boolean(is_current);
    const { data, error } = await db.from('academic_years').update(patch).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json(data);
  })
);

competitionsRouter.delete(
  '/academic-years/:id',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    if (req.query.permanent === 'true') {
      const { error } = await db.from('academic_years').delete().eq('id', req.params.id);
      if (error) {
        if (error.code === '23503') {
          throw new AppError(409, 'Academic year is referenced by events or settings. Archive it instead or update references first.');
        }
        throw error;
      }
    } else {
      const { error } = await db.from('academic_years').update({ is_archived: true, is_current: false }).eq('id', req.params.id);
      if (error) throw error;
    }
    res.status(204).send();
  })
);

/* ==================== EVENTS ==================== */
competitionsRouter.get(
  '/events',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: events, error }, { data: ayRows }] = await Promise.all([
      db.from('events').select('*').eq('is_archived', false).order('start_date', { ascending: false }),
      db.from('academic_years').select('id,name,semester'),
    ]);
    if (error) throw error;
    const ayMap = Object.fromEntries((ayRows || []).map((a) => [a.id, `${a.name} (${a.semester})`]));
    res.json((events || []).map((e) => ({ ...e, academic_year_label: ayMap[e.academic_year_id] || null })));
  })
);

competitionsRouter.post(
  '/events',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = eventCreateSchema.parse(req.body);
    const db = req.db!;
    if (parsed.end_date < parsed.start_date) {
      throw new AppError(400, 'end_date must be on or after start_date.');
    }
    const { data, error } = await db
      .from('events')
      .insert({ ...parsed, created_by: req.user!.id })
      .select()
      .single();
    if (error) throw error;
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'events',
      actionType: 'CREATE',
      entityTable: 'events',
      entityId: data.id,
      summary: `Created school sports event "${data.name}"`,
    });
    res.status(201).json(data);
  })
);

competitionsRouter.patch(
  '/events/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = eventCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data: current } = await db.from('events').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Event not found.');
    const nextStart = parsed.start_date ?? current.start_date;
    const nextEnd = parsed.end_date ?? current.end_date;
    if (nextEnd < nextStart) {
      throw new AppError(400, 'end_date must be on or after start_date.');
    }
    const { data, error } = await db.from('events').update(parsed).eq('id', req.params.id).select().single();
    if (error) throw error;
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'events',
      actionType: 'UPDATE',
      entityTable: 'events',
      entityId: data.id,
      summary: `Updated event "${data.name}"`,
    });
    res.json(data);
  })
);

competitionsRouter.delete(
  '/events/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { error } = await db.from('events').update({ is_archived: true }).eq('id', req.params.id);
    if (error) throw error;
    res.status(204).send();
  })
);

/* ==================== TOURNAMENTS ==================== */
competitionsRouter.get(
  '/tournaments',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: tournaments, error }, { data: sports }, { data: ttRows }] = await Promise.all([
      db.from('tournaments').select('*').eq('is_archived', false).order('start_date', { ascending: false }),
      db.from('sports').select('id,name,sport_code,scoring_type').eq('is_archived', false),
      db.from('tournament_teams').select('tournament_id,team_id,registration_status'),
    ]);
    if (error) throw error;
    const sportMap = Object.fromEntries((sports || []).map((s) => [s.id, s]));
    const enriched = (tournaments || []).map((t) => ({
      ...t,
      included_sports: (t.included_sport_ids || []).map((sid: string) => sportMap[sid]).filter(Boolean),
      registered_teams_count: (ttRows || []).filter((x) => x.tournament_id === t.id && x.registration_status === 'approved').length,
    }));
    res.json(enriched);
  })
);

competitionsRouter.post(
  '/tournaments',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = tournamentCreateSchema.parse(req.body);
    if (parsed.end_date < parsed.start_date) {
      throw new AppError(400, 'end_date must be on or after start_date.');
    }
    const db = req.db!;
    const { data, error } = await db
      .from('tournaments')
      .insert({
        event_id: parsed.event_id || null,
        name: parsed.name,
        season: parsed.season,
        category_name: parsed.category_name,
        format: parsed.format,
        start_date: parsed.start_date,
        end_date: parsed.end_date,
        status: parsed.status,
        included_sport_ids: parsed.included_sport_ids,
        sport_id: parsed.included_sport_ids[0] || null,
        description: parsed.description || null,
      })
      .select()
      .single();
    if (error) throw error;

    if (parsed.included_sport_ids.length > 0) {
      await db
        .from('event_sports')
        .insert(parsed.included_sport_ids.map((sid) => ({ event_id: data.id, sport_id: sid })));
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'tournaments',
      actionType: 'CREATE',
      entityTable: 'tournaments',
      entityId: data.id,
      summary: `Created tournament "${data.name}" (${data.format})`,
    });
    res.status(201).json(data);
  })
);

competitionsRouter.patch(
  '/tournaments/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = tournamentCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data: current } = await db.from('tournaments').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Tournament not found.');
    const nextStart = parsed.start_date ?? current.start_date;
    const nextEnd = parsed.end_date ?? current.end_date;
    if (nextEnd < nextStart) {
      throw new AppError(400, 'end_date must be on or after start_date.');
    }
    const updates: Record<string, unknown> = { ...parsed };
    if (parsed.included_sport_ids) {
      updates.sport_id = parsed.included_sport_ids[0] || null;
    }
    const { data, error } = await db
      .from('tournaments')
      .update(updates)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;

    if (parsed.included_sport_ids) {
      await db.from('event_sports').delete().eq('event_id', data.id);
      if (parsed.included_sport_ids.length > 0) {
        await db
          .from('event_sports')
          .insert(parsed.included_sport_ids.map((sid) => ({ event_id: data.id, sport_id: sid })));
      }
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'tournaments',
      actionType: 'UPDATE',
      entityTable: 'tournaments',
      entityId: data.id,
      summary: `Updated tournament "${data.name}"`,
    });
    res.json(data);
  })
);

competitionsRouter.delete(
  '/tournaments/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data: current } = await db.from('tournaments').select('*').eq('id', req.params.id).maybeSingle();
    if (!current) throw new AppError(404, 'Event / Tournament not found.');
    const permanent = req.query.permanent === 'true';

    if (permanent) {
      await db.from('team_points').delete().eq('tournament_id', current.id);
      await db.from('tournament_teams').delete().eq('tournament_id', current.id);
      await db.from('event_sports').delete().eq('event_id', current.id);
      const { error } = await db.from('tournaments').delete().eq('id', current.id);
      if (error) throw error;
    } else {
      const { error } = await db.from('tournaments').update({ is_archived: true }).eq('id', current.id);
      if (error) throw error;
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'tournaments',
      actionType: permanent ? 'DELETE' : 'ARCHIVE',
      entityTable: 'tournaments',
      entityId: current.id,
      summary: `${permanent ? 'Deleted' : 'Archived'} event "${current.name}"`,
    });
    res.status(204).send();
  })
);

competitionsRouter.post(
  '/tournaments/:id/brackets/generate',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const {
      sport_id,
      division = 'Open',
      format = 'SINGLE_ELIMINATION',
      team_ids = [],
      venue_id = null,
      start_time = new Date(Date.now() + 86_400_000).toISOString(),
      clear_existing = true,
    } = req.body as {
      sport_id: string;
      division?: string;
      format?: 'SINGLE_ELIMINATION' | 'DOUBLE_ELIMINATION' | 'ROUND_ROBIN';
      team_ids: string[];
      venue_id?: string | null;
      start_time?: string;
      clear_existing?: boolean;
    };

    if (!sport_id || team_ids.length < 2) {
      throw new AppError(400, 'Select a sport and at least 2 participating teams.');
    }
    const db = req.db!;
    const { data: teamRows, error: tErr } = await db
      .from('teams')
      .select('id,name')
      .in('id', team_ids);
    if (tErr || !teamRows || teamRows.length < 2) {
      throw new AppError(400, 'Could not load at least 2 valid teams.');
    }

    const ordered = team_ids.map((id) => teamRows.find((t) => t.id === id)).filter(Boolean) as Array<{
      id: string;
      name: string;
    }>;

    if (clear_existing) {
      await db
        .from('matches')
        .delete()
        .eq('tournament_id', req.params.id)
        .eq('sport_id', sport_id)
        .eq('division', division);
    }

    const slots =
      format === 'ROUND_ROBIN'
        ? generateRoundRobinSlots(ordered, start_time)
        : format === 'DOUBLE_ELIMINATION'
          ? generateDoubleEliminationSlots(ordered, start_time)
          : generateSingleEliminationSlots(ordered, start_time);

    const inserted: Array<Record<string, unknown> & { id: string; round_number: number; match_number: number }> = [];
    for (const s of slots) {
      const { data: row, error: insErr } = await db
        .from('matches')
        .insert({
          tournament_id: req.params.id,
          sport_id,
          venue_id: venue_id || null,
          division,
          match_format: s.match_format,
          round_number: s.round_number,
          match_number: s.match_number,
          bracket_slot: s.bracket_slot,
          team_a_id: s.team_a_id,
          team_b_id: s.team_b_id,
          winner_team_id: s.winner_team_id,
          status: s.status,
          verification_status: s.score_details.bye ? 'verified' : 'unverified',
          score_details: s.score_details,
          scheduled_start: s.scheduled_start,
          scheduled_end: s.scheduled_end,
        })
        .select()
        .single();
      if (insErr) throw insErr;
      inserted.push(row);
    }

    // Wire downstream next_match_id links cleanly
    for (let i = 0; i < slots.length; i++) {
      const next = slots[i].next_round_slot;
      if (!next) continue;
      const target = inserted.find(
        (m) => m.round_number === next.round && m.match_number === next.match
      );
      if (target) {
        await db
          .from('matches')
          .update({ next_match_id: target.id, next_match_slot: next.side })
          .eq('id', inserted[i].id);
      }
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'tournaments',
      actionType: 'GENERATE_BRACKET',
      entityTable: 'matches',
      entityId: req.params.id,
      summary: `Generated ${format} bracket (${inserted.length} slots) for tournament ${req.params.id}`,
    });

    res.status(201).json({ created_count: inserted.length, matches: inserted });
  })
);

/* ==================== EVENT-SCOPED WORKSPACE & SPORTS CATALOG ==================== */
competitionsRouter.get(
  '/tournaments/:id/workspace',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const tournamentId = req.params.id;
    const { data: tournament, error } = await db
      .from('tournaments')
      .select('*')
      .eq('id', tournamentId)
      .eq('is_archived', false)
      .single();
    if (error || !tournament) throw new AppError(404, 'Event / Tournament not found.');

    const [{ data: esRows }, { data: allSports }, { data: teams }, { data: matches }, { data: results }, { data: venues }, { data: coaches }, { data: members }] =
      await Promise.all([
        db.from('event_sports').select('*').eq('event_id', tournamentId),
        db.from('sports').select('*').eq('is_archived', false).order('name'),
        db.from('teams').select('*').eq('tournament_id', tournamentId).eq('is_archived', false).order('name'),
        db.from('matches').select('*').eq('tournament_id', tournamentId).eq('is_archived', false).order('round_number').order('match_number').order('scheduled_start'),
        db.from('match_results').select('*'),
        db.from('venues').select('id,name,location').eq('is_archived', false),
        db.from('team_coaches').select('team_id,role_type,coaches(id,full_name)'),
        db.from('team_members').select('team_id,status'),
      ]);

    const sportMap = Object.fromEntries((allSports || []).map((s) => [s.id, s]));
    const sportIdsSet = new Set<string>([
      ...((tournament.included_sport_ids as string[] | null) || []),
      ...(esRows || []).map((r) => r.sport_id),
      ...(teams || []).map((t) => t.sport_id),
    ]);
    const includedSports = [...sportIdsSet]
      .map((sid) => {
        const sp = sportMap[sid];
        if (!sp) return null;
        const es = (esRows || []).find((x) => x.sport_id === sid);
        return { ...sp, bracket_format: es?.bracket_format || tournament.format || 'SINGLE_ELIMINATION' };
      })
      .filter(Boolean);

    const teamMap = Object.fromEntries((teams || []).map((t) => [t.id, t]));
    const venueMap = Object.fromEntries((venues || []).map((v) => [v.id, v]));
    const resMap = Object.fromEntries((results || []).map((r) => [r.match_id, r]));

    const enrichedTeams = (teams || []).map((t) => ({
      ...t,
      sport_name: sportMap[t.sport_id]?.name || 'Sport',
      roster_count: (members || []).filter((m) => m.team_id === t.id && m.status === 'active').length,
      coaches: (coaches || []).filter((c) => c.team_id === t.id),
    }));

    const enrichedMatches = (matches || []).map((m) => ({
      ...m,
      sport: sportMap[m.sport_id] || null,
      venue: m.venue_id ? venueMap[m.venue_id] || null : null,
      team_a: m.team_a_id ? teamMap[m.team_a_id] || null : null,
      team_b: m.team_b_id ? teamMap[m.team_b_id] || null : null,
      result: resMap[m.id] || null,
    }));

    res.json({
      tournament,
      includedSports,
      allSports: allSports || [],
      teams: enrichedTeams,
      matches: enrichedMatches,
    });
  })
);

competitionsRouter.post(
  '/tournaments/:id/sports',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const tournamentId = req.params.id;
    const { sport_id, bracket_format } = req.body as { sport_id?: string; bracket_format?: string };
    if (!sport_id) throw new AppError(400, 'sport_id is required.');

    const { data: tournament } = await db.from('tournaments').select('*').eq('id', tournamentId).single();
    if (!tournament) throw new AppError(404, 'Event / Tournament not found.');

    const nextIds = Array.from(new Set([...((tournament.included_sport_ids as string[] | null) || []), sport_id]));
    await db.from('tournaments').update({ included_sport_ids: nextIds, sport_id: tournament.sport_id || sport_id }).eq('id', tournamentId);
    await db.from('event_sports').upsert(
      { event_id: tournamentId, sport_id, bracket_format: bracket_format || tournament.format || 'SINGLE_ELIMINATION' },
      { onConflict: 'event_id,sport_id' }
    );

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'tournaments',
      actionType: 'ADD_EVENT_SPORT',
      entityTable: 'event_sports',
      entityId: tournamentId,
      summary: `Added sport ${sport_id} to event ${tournament.name}`,
    });
    res.status(201).json({ ok: true, included_sport_ids: nextIds });
  })
);

competitionsRouter.delete(
  '/tournaments/:id/sports/:sportId',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const tournamentId = req.params.id;
    const sportId = req.params.sportId;
    const { data: tournament } = await db.from('tournaments').select('*').eq('id', tournamentId).single();
    if (!tournament) throw new AppError(404, 'Event / Tournament not found.');

    const nextIds = ((tournament.included_sport_ids as string[] | null) || []).filter((id) => id !== sportId);
    await db.from('tournaments').update({ included_sport_ids: nextIds }).eq('id', tournamentId);
    await db.from('event_sports').delete().eq('event_id', tournamentId).eq('sport_id', sportId);

    res.status(204).send();
  })
);
