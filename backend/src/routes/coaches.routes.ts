import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { coachCreateSchema } from '../validators/schemas.js';

export const coachesRouter = Router();

coachesRouter.get(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: coaches, error }, { data: assignments }, { data: sessions }] = await Promise.all([
      db.from('coaches').select('*').eq('is_archived', false).order('full_name'),
      db.from('team_coaches').select('*, teams(id,name,division,sport_id)'),
      db.from('training_sessions').select('id,coach_id,team_id,title,session_date,status').eq('is_archived', false),
    ]);
    if (error) throw error;

    const enriched = (coaches || []).map((c) => ({
      ...c,
      assigned_teams: (assignments || []).filter((a) => a.coach_id === c.id),
      training_sessions: (sessions || []).filter((s) => s.coach_id === c.id),
    }));
    res.json(enriched);
  })
);

coachesRouter.post(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = coachCreateSchema.parse(req.body);
    const db = req.db!;
    const { data, error } = await db
      .from('coaches')
      .insert({
        profile_id: parsed.profile_id || null,
        full_name: parsed.full_name,
        email: parsed.email || null,
        phone: parsed.phone || null,
        specialization: parsed.specialization || null,
        years_experience: parsed.years_experience,
        certification: parsed.certification || null,
        bio: parsed.bio || null,
        status: parsed.status,
      })
      .select()
      .single();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'coaches',
      actionType: 'CREATE',
      entityTable: 'coaches',
      entityId: data.id,
      summary: `Registered coach ${data.full_name}`,
      afterData: data,
    });
    res.status(201).json(data);
  })
);

coachesRouter.patch(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = coachCreateSchema.partial().parse(req.body);
    const db = req.db!;
    const { data: current } = await db.from('coaches').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Coach not found.');
    const { data, error } = await db.from('coaches').update(parsed).eq('id', req.params.id).select().single();
    if (error) throw error;
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'coaches',
      actionType: 'UPDATE',
      entityTable: 'coaches',
      entityId: data.id,
      summary: `Updated coach ${data.full_name}`,
      beforeData: current,
      afterData: data,
    });
    res.json(data);
  })
);

coachesRouter.post(
  '/:id/assign-team',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { team_id, role_type = 'head_coach' } = req.body as { team_id: string; role_type?: string };
    const { data, error } = await db
      .from('team_coaches')
      .upsert(
        { coach_id: req.params.id, team_id, role_type },
        { onConflict: 'team_id,coach_id' }
      )
      .select()
      .single();
    if (error) throw error;
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'coaches',
      actionType: 'ASSIGN',
      entityTable: 'team_coaches',
      entityId: data.id,
      summary: `Assigned coach to team (${role_type})`,
    });
    res.status(201).json(data);
  })
);

coachesRouter.delete(
  '/:id/assign-team/:teamId',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const { error } = await req.db!
      .from('team_coaches')
      .delete()
      .eq('coach_id', req.params.id)
      .eq('team_id', req.params.teamId);
    if (error) throw error;
    res.status(204).send();
  })
);

coachesRouter.delete(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data: current } = await db.from('coaches').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Coach not found.');
    const hardDelete = req.query.permanent === 'true' && req.user!.role === 'super_admin';
    if (hardDelete) {
      await db.from('team_coaches').delete().eq('coach_id', req.params.id);
      const { error } = await db.from('coaches').delete().eq('id', req.params.id);
      if (error) throw error;
    } else {
      const { error } = await db.from('coaches').update({ is_archived: true }).eq('id', req.params.id);
      if (error) throw error;
    }
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'coaches',
      actionType: hardDelete ? 'DELETE' : 'ARCHIVE',
      entityTable: 'coaches',
      entityId: current.id,
      summary: `Archived coach ${current.full_name}`,
    });
    res.status(204).send();
  })
);
