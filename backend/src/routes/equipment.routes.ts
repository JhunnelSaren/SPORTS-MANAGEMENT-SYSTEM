import { Router } from 'express';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { recordEquipmentTransaction } from '../services/equipmentService.js';
import { equipmentCreateSchema, equipmentTxSchema } from '../validators/schemas.js';

export const equipmentRouter = Router();

equipmentRouter.get(
  '/categories',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach', 'equipment_manager'),
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!.from('equipment_categories').select('*').order('name');
    if (error) throw error;
    res.json(data || []);
  })
);

equipmentRouter.post(
  '/categories',
  requireAuth,
  requireRoles('super_admin', 'equipment_manager', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const { name, description } = req.body;
    const { data, error } = await req.db!
      .from('equipment_categories')
      .insert({ name, description: description || null })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json(data);
  })
);

equipmentRouter.patch(
  '/categories/:id',
  requireAuth,
  requireRoles('super_admin', 'equipment_manager', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const { name, description } = req.body as { name?: string; description?: string | null };
    const patch: Record<string, unknown> = {};
    if (name !== undefined) {
      if (String(name).trim().length < 2) throw new AppError(400, 'Category name is required.');
      patch.name = String(name).trim();
    }
    if (description !== undefined) patch.description = description || null;
    const { data, error } = await req.db!.from('equipment_categories').update(patch).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json(data);
  })
);

equipmentRouter.delete(
  '/categories/:id',
  requireAuth,
  requireRoles('super_admin', 'equipment_manager'),
  asyncHandler(async (req, res) => {
    const { error } = await req.db!.from('equipment_categories').delete().eq('id', req.params.id);
    if (error) {
      if (error.code === '23503') {
        throw new AppError(409, 'Category is currently assigned to equipment items.');
      }
      throw error;
    }
    res.status(204).send();
  })
);

equipmentRouter.get(
  '/',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator', 'coach', 'equipment_manager'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: items, error }, { data: tx }] = await Promise.all([
      db.from('equipment').select('*').eq('is_archived', false).order('name'),
      db.from('equipment_transactions').select('*, teams(id,name), coaches(id,full_name)').order('created_at', { ascending: false }).limit(50),
    ]);
    if (error) throw error;
    res.json({ items: items || [], transactions: tx || [] });
  })
);

equipmentRouter.post(
  '/',
  requireAuth,
  requireRoles('super_admin', 'equipment_manager', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = equipmentCreateSchema.parse(req.body);
    const db = req.db!;
    const { data, error } = await db
      .from('equipment')
      .insert({
        ...parsed,
        available_quantity: parsed.total_quantity,
        damaged_quantity: 0,
        missing_quantity: 0,
        status: 'available',
      })
      .select()
      .single();
    if (error) throw error;

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'equipment',
      actionType: 'CREATE',
      entityTable: 'equipment',
      entityId: data.id,
      summary: `Registered equipment item "${data.name}" (${data.total_quantity} units)`,
    });
    res.status(201).json(data);
  })
);

equipmentRouter.patch(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'equipment_manager', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = equipmentCreateSchema.partial().parse(req.body);
    const { data, error } = await req.db!
      .from('equipment')
      .update(parsed)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  })
);

equipmentRouter.post(
  '/:id/transactions',
  requireAuth,
  requireRoles('super_admin', 'equipment_manager', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = equipmentTxSchema.parse(req.body);
    const result = await recordEquipmentTransaction(req.db!, req.params.id, {
      ...parsed,
      recorded_by: req.user!.id,
    });
    await writeAuditLog({
      db: req.db!,
      user: req.user,
      moduleName: 'equipment',
      actionType: `TX_${parsed.transaction_type.toUpperCase()}`,
      entityTable: 'equipment_transactions',
      entityId: result.transaction.id,
      summary: `${parsed.transaction_type} x${parsed.quantity} (${result.equipment.name})`,
    });
    res.status(201).json(result);
  })
);

equipmentRouter.delete(
  '/:id',
  requireAuth,
  requireRoles('super_admin', 'equipment_manager'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data: current } = await db.from('equipment').select('*').eq('id', req.params.id).single();
    if (!current) throw new AppError(404, 'Equipment item not found.');
    if (req.query.permanent === 'true' && req.user!.role === 'super_admin') {
      const { error } = await db.from('equipment').delete().eq('id', req.params.id);
      if (error) {
        if (error.code === '23503') {
          throw new AppError(409, 'Equipment has transaction ledger history and was archived instead.');
        }
        throw error;
      }
    } else {
      const { error } = await db.from('equipment').update({ is_archived: true }).eq('id', req.params.id);
      if (error) throw error;
    }
    res.status(204).send();
  })
);
