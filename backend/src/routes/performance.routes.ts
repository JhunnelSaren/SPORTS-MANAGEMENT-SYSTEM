import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { performanceCreateSchema } from '../validators/schemas.js';

export const performanceRouter = Router();

performanceRouter.get(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    let query = db
      .from('performance_records')
      .select('*, performance_statistics(*), athletes(id,full_name,student_id_number), sports(id,name,stat_schema), teams(id,name)')
      .order('recorded_date', { ascending: false });

    if (req.query.athlete_id) query = query.eq('athlete_id', String(req.query.athlete_id));
    if (req.query.sport_id) query = query.eq('sport_id', String(req.query.sport_id));

    const { data, error } = await query;
    if (error) throw error;
    res.json(data || []);
  })
);

performanceRouter.post(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const parsed = performanceCreateSchema.parse(req.body);
    const db = req.db!;
    const { data: rec, error } = await db
      .from('performance_records')
      .insert({
        athlete_id: parsed.athlete_id,
        team_id: parsed.team_id || null,
        sport_id: parsed.sport_id || null,
        match_id: parsed.match_id || null,
        training_session_id: parsed.training_session_id || null,
        recorded_date: parsed.recorded_date,
        overall_rating: parsed.overall_rating ?? null,
        notes: parsed.notes || null,
        recorded_by: req.user!.id,
      })
      .select()
      .single();
    if (error) throw error;

    if (parsed.stats.length > 0) {
      const { error: statErr } = await db.from('performance_statistics').insert(
        parsed.stats.map((s) => ({
          record_id: rec.id,
          stat_key: s.stat_key,
          stat_label: s.stat_label,
          stat_value: s.stat_value,
          unit: s.unit || '',
        }))
      );
      if (statErr) throw statErr;
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'performance',
      actionType: 'CREATE',
      entityTable: 'performance_records',
      entityId: rec.id,
      summary: `Recorded ${parsed.stats.length} sport-specific performance metric(s) for athlete ${parsed.athlete_id}`,
    });

    const { data: full } = await db
      .from('performance_records')
      .select('*, performance_statistics(*), athletes(id,full_name), sports(id,name)')
      .eq('id', rec.id)
      .single();

    res.status(201).json(full || rec);
  })
);

performanceRouter.patch(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const parsed = performanceCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data: current } = await db.from('performance_records').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Performance record not found.');

    const { stats, ...fields } = parsed;
    if (Object.keys(fields).length > 0) {
      const { error } = await db.from('performance_records').update(fields).eq('id', req.params.id);
      if (error) throw error;
    }

    if (Array.isArray(stats)) {
      await db.from('performance_statistics').delete().eq('record_id', req.params.id);
      if (stats.length > 0) {
        const { error: statErr } = await db.from('performance_statistics').insert(
          stats.map((s) => ({
            record_id: req.params.id,
            stat_key: s.stat_key,
            stat_label: s.stat_label,
            stat_value: s.stat_value,
            unit: s.unit || '',
          }))
        );
        if (statErr) throw statErr;
      }
    }

    const { data: full } = await db
      .from('performance_records')
      .select('*, performance_statistics(*), athletes(id,full_name,student_id_number), sports(id,name,stat_schema), teams(id,name)')
      .eq('id', req.params.id)
      .single();
    res.json(full);
  })
);

performanceRouter.delete(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const { error } = await req.db!.from('performance_records').delete().eq('id', req.params.id);
    if (error) throw error;
    res.status(204).send();
  })
);

performanceRouter.get(
  '/achievements',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    let q = db
      .from('athlete_achievements')
      .select('*, athletes(id,full_name), tournaments(id,name)')
      .order('award_date', { ascending: false });
    if (req.query.athlete_id) q = q.eq('athlete_id', String(req.query.athlete_id));
    const { data, error } = await q;
    if (error) throw error;
    res.json(data || []);
  })
);

performanceRouter.post(
  '/achievements',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const { athlete_id, tournament_id, title, category, award_date, description } = req.body;
    if (!athlete_id || !title) throw new AppError(400, 'athlete_id and title are required.');
    const { data, error } = await req.db!
      .from('athlete_achievements')
      .insert({
        athlete_id,
        tournament_id: tournament_id || null,
        title,
        category: category || 'Award',
        award_date: award_date || new Date().toISOString().slice(0, 10),
        description: description || null,
      })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  })
);

performanceRouter.patch(
  '/achievements/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const { athlete_id, tournament_id, title, category, award_date, description } = req.body;
    const patch: Record<string, unknown> = {};
    if (athlete_id !== undefined) patch.athlete_id = athlete_id;
    if (tournament_id !== undefined) patch.tournament_id = tournament_id || null;
    if (title !== undefined) patch.title = title;
    if (category !== undefined) patch.category = category;
    if (award_date !== undefined) patch.award_date = award_date;
    if (description !== undefined) patch.description = description || null;
    const { data, error } = await req.db!
      .from('athlete_achievements')
      .update(patch)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  })
);

performanceRouter.delete(
  '/achievements/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const { error } = await req.db!.from('athlete_achievements').delete().eq('id', req.params.id);
    if (error) throw error;
    res.status(204).send();
  })
);
