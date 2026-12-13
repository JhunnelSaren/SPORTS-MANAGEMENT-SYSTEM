import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { checkScheduleConflicts } from '../services/conflictService.js';
import {
  maintenanceCreateSchema,
  reservationCreateSchema,
  venueCreateSchema,
} from '../validators/schemas.js';

export const facilitiesRouter = Router();

facilitiesRouter.get(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach', 'equipment_manager', 'referee'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: venues, error }, { data: reservations }, { data: maintenance }] = await Promise.all([
      db.from('venues').select('*').eq('is_archived', false).order('name'),
      db
        .from('facility_reservations')
        .select('*, venues(id,name), teams(id,name)')
        .order('start_time', { ascending: false }),
      db.from('facility_maintenance').select('*, venues(id,name)').order('scheduled_start', { ascending: false }),
    ]);
    if (error) throw error;
    res.json({ venues: venues || [], reservations: reservations || [], maintenance: maintenance || [] });
  })
);

facilitiesRouter.post(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = venueCreateSchema.parse(req.body);
    const { data, error } = await req.db!
      .from('venues')
      .insert({ ...parsed, supported_sports: [] })
      .select()
      .single();
    if (error) throw error;
    await writeAuditLog({
      db: req.db!,
      user: req.user,
      moduleName: 'facilities',
      actionType: 'CREATE',
      entityTable: 'venues',
      entityId: data.id,
      summary: `Registered venue ${data.name} (${data.location})`,
    });
    res.status(201).json(data);
  })
);

facilitiesRouter.patch(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = venueCreateSchema.partial().parse(req.body);
    const { data, error } = await req.db!.from('venues').update(parsed).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json(data);
  })
);

facilitiesRouter.delete(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const { error } = await req.db!.from('venues').update({ is_archived: true }).eq('id', req.params.id);
    if (error) throw error;
    res.status(204).send();
  })
);

facilitiesRouter.post(
  '/reservations',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const parsed = reservationCreateSchema.parse(req.body);
    if (new Date(parsed.end_time) <= new Date(parsed.start_time)) {
      throw new AppError(400, 'end_time must be after start_time.');
    }
    const conflicts = await checkScheduleConflicts({
      db: req.db!,
      venueId: parsed.venue_id,
      startIso: parsed.start_time,
      endIso: parsed.end_time,
    });
    if (conflicts.length > 0) {
      throw new AppError(409, conflicts[0].reason, conflicts);
    }

    const { data, error } = await req.db!
      .from('facility_reservations')
      .insert({
        ...parsed,
        reserved_by: req.user!.id,
        status: 'confirmed',
      })
      .select()
      .single();
    if (error) throw error;
    await writeAuditLog({
      db: req.db!,
      user: req.user,
      moduleName: 'facilities',
      actionType: 'RESERVE',
      entityTable: 'facility_reservations',
      entityId: data.id,
      summary: `Reserved facility for "${data.title}"`,
    });
    res.status(201).json(data);
  })
);

facilitiesRouter.patch(
  '/reservations/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach'),
  asyncHandler(async (req, res) => {
    const { status } = req.body as { status?: string };
    const { data, error } = await req.db!
      .from('facility_reservations')
      .update({ status })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  })
);

facilitiesRouter.post(
  '/maintenance',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'equipment_manager'),
  asyncHandler(async (req, res) => {
    const parsed = maintenanceCreateSchema.parse(req.body);
    if (new Date(parsed.scheduled_end) <= new Date(parsed.scheduled_start)) {
      throw new AppError(400, 'scheduled_end must be after scheduled_start.');
    }
    const { data, error } = await req.db!
      .from('facility_maintenance')
      .insert({
        ...parsed,
        reported_by: req.user!.id,
      })
      .select()
      .single();
    if (error) throw error;
    if (parsed.status === 'in_progress') {
      await req.db!.from('venues').update({ status: 'maintenance' }).eq('id', parsed.venue_id);
    }
    res.status(201).json(data);
  })
);

facilitiesRouter.patch(
  '/maintenance/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'equipment_manager'),
  asyncHandler(async (req, res) => {
    const { status } = req.body as { status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled' };
    const db = req.db!;
    const { data, error } = await db
      .from('facility_maintenance')
      .update({ status })
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    if (data?.venue_id) {
      if (status === 'in_progress') {
        await db.from('venues').update({ status: 'maintenance' }).eq('id', data.venue_id);
      } else if (status === 'completed' || status === 'cancelled') {
        await db.from('venues').update({ status: 'available' }).eq('id', data.venue_id);
      }
    }
    res.json(data);
  })
);
