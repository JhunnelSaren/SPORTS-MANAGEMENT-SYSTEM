import { Router } from 'express';
import { getAdminOrAnonSupabase } from '../config/supabase.js';
import { requireAuth, requireRoles } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { normalizeRole } from '../types/auth.js';
import { announcementCreateSchema } from '../validators/schemas.js';

export const communicationsRouter = Router();

communicationsRouter.get(
  '/announcements',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!
      .from('announcements')
      .select('*')
      .eq('is_archived', false)
      .order('is_pinned', { ascending: false })
      .order('published_at', { ascending: false });
    if (error) throw error;
    res.json(data || []);
  })
);

communicationsRouter.post(
  '/announcements',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = announcementCreateSchema.parse(req.body);
    const db = req.db!;
    const { data: created, error } = await db
      .from('announcements')
      .insert({
        ...parsed,
        author_id: req.user!.id,
      })
      .select()
      .single();
    if (error) throw error;

    // Fan out per-user notifications for targeted roles using authenticated caller or service client
    const targetClient = db;
    const { data: profs } = await targetClient.from('profiles').select('id,role,is_active').eq('is_active', true);
    const recipients = (profs || []).filter(
      (p) => parsed.target_role === 'all' || normalizeRole(p.role) === parsed.target_role
    );
    if (recipients.length > 0) {
      const { error: notifErr } = await db.from('notifications').insert(
        recipients.map((r) => ({
          recipient_id: r.id,
          announcement_id: created.id,
          title: created.title,
          message: created.body.slice(0, 240),
          type: created.category === 'schedule' ? 'schedule' : created.category === 'alert' ? 'alert' : 'info',
          link_path: '/announcements',
        }))
      );
      if (notifErr) throw notifErr;
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'announcements',
      actionType: 'CREATE',
      entityTable: 'announcements',
      entityId: created.id,
      summary: `Published announcement "${created.title}" to ${parsed.target_role}`,
    });
    res.status(201).json(created);
  })
);

communicationsRouter.patch(
  '/announcements/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const parsed = announcementCreateSchema.partial().parse(req.body);
    const { data, error } = await req.db!
      .from('announcements')
      .update(parsed)
      .eq('id', req.params.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  })
);

communicationsRouter.delete(
  '/announcements/:id',
  requireAuth,
  requireRoles('super_admin', 'sports_coordinator'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    if (req.query.permanent === 'true' && req.user!.role === 'super_admin') {
      await db.from('notifications').delete().eq('announcement_id', req.params.id);
      const { error } = await db.from('announcements').delete().eq('id', req.params.id);
      if (error) throw error;
    } else {
      const { error } = await db.from('announcements').update({ is_archived: true }).eq('id', req.params.id);
      if (error) throw error;
    }
    res.status(204).send();
  })
);

communicationsRouter.get(
  '/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!
      .from('notifications')
      .select('*')
      .eq('recipient_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw error;
    res.json(data || []);
  })
);

communicationsRouter.patch(
  '/notifications/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('recipient_id', req.user!.id)
      .select()
      .single();
    if (error) throw error;
    res.json(data);
  })
);

communicationsRouter.post(
  '/notifications/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { error } = await req.db!
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('recipient_id', req.user!.id)
      .eq('is_read', false);
    if (error) throw error;
    res.json({ ok: true });
  })
);
