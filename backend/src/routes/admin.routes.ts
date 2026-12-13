import { Router } from 'express';
import { hasServiceRoleKey } from '../config/env.js';
import { getAdminOrAnonSupabase } from '../config/supabase.js';
import { invalidateAuthCache, requireAuth, requireRoles } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import {
  systemSettingsUpdateSchema,
  userCreateSchema,
  userUpdateSchema,
} from '../validators/schemas.js';

export const adminRouter = Router();

/* ==================== SYSTEM SETTINGS ==================== */
adminRouter.get(
  '/settings',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const { data, error } = await db
      .from('system_settings')
      .select('*, academic_years:current_academic_year_id(id,name,semester)')
      .eq('id', 'default')
      .maybeSingle();
    if (error) throw error;
    const ay = data?.academic_years as { id?: string; name?: string; semester?: string } | null;
    res.json(
      data
        ? { ...data, academic_year: ay?.name || null }
        : {
            id: 'default',
            school_name: 'School / College Sports Department',
            system_name: 'SC-SMS Sports Management System',
            academic_year: '2026-2027',
          }
    );
  })
);

adminRouter.put(
  '/settings',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const parsed = systemSettingsUpdateSchema.parse(req.body);
    const { data, error } = await req.db!
      .from('system_settings')
      .upsert({ id: 'default', ...parsed, updated_by: req.user!.id }, { onConflict: 'id' })
      .select()
      .single();
    if (error) throw error;
    await writeAuditLog({
      db: req.db!,
      user: req.user,
      moduleName: 'settings',
      actionType: 'UPDATE_SETTINGS',
      entityTable: 'system_settings',
      entityId: 'default',
      summary: `Updated school & system settings (${data.school_name})`,
    });
    res.json(data);
  })
);

/* ==================== ROLES & PERMISSIONS ==================== */
adminRouter.get(
  '/roles',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: roles, error }, { data: permissions }, { data: rolePerms }] = await Promise.all([
      db.from('roles').select('*').order('name'),
      db.from('permissions').select('*').order('module').order('action'),
      db.from('role_permissions').select('*'),
    ]);
    if (error) throw error;
    res.json({
      roles: roles || [],
      permissions: permissions || [],
      rolePermissions: rolePerms || [],
    });
  })
);

adminRouter.put(
  '/roles/:roleId/permissions',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const { permission_ids = [] } = req.body as { permission_ids: string[] };
    const db = req.db!;
    await db.from('role_permissions').delete().eq('role_id', req.params.roleId);
    if (permission_ids.length > 0) {
      const { error } = await db
        .from('role_permissions')
        .insert(permission_ids.map((pid) => ({ role_id: req.params.roleId, permission_id: pid })));
      if (error) throw error;
    }
    invalidateAuthCache();
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'users',
      actionType: 'UPDATE_PERMISSIONS',
      entityTable: 'role_permissions',
      entityId: req.params.roleId,
      summary: `Updated ${permission_ids.length} permission(s) for role ${req.params.roleId}`,
    });
    res.json({ ok: true, count: permission_ids.length });
  })
);

/* ==================== USERS ==================== */
adminRouter.get(
  '/users',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const { data, error } = await req.db!
      .from('profiles')
      .select('id,username,email,full_name,role,role_id,is_active,created_at,updated_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json(data || []);
  })
);

adminRouter.post(
  '/users',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const parsed = userCreateSchema.parse(req.body);
    const db = req.db!;
    if (parsed.role === 'super_admin') {
      const { data: existingAdmins } = await db
        .from('profiles')
        .select('id')
        .in('role', ['admin', 'super_admin'])
        .limit(1);
      if (existingAdmins && existingAdmins.length > 0) {
        throw new AppError(409, 'Only one System Administrator account is allowed in this system.');
      }
    }
    const email = parsed.email || `${parsed.username}@sportsportal.com`;

    let createdUser: Record<string, unknown>;
    if (hasServiceRoleKey()) {
      const adminSb = getAdminOrAnonSupabase();
      const { data: authRes, error: authErr } = await adminSb.auth.admin.createUser({
        email,
        password: parsed.password,
        email_confirm: true,
        app_metadata: { role: parsed.role },
        user_metadata: { username: parsed.username, full_name: parsed.full_name },
      });
      if (authErr || !authRes.user) throw new AppError(400, authErr?.message || 'Unable to create auth user.');
      const { data: roleRow } = await adminSb.from('roles').select('id').eq('code', parsed.role).maybeSingle();
      const { data: prof, error: profErr } = await adminSb
        .from('profiles')
        .upsert({
          id: authRes.user.id,
          email,
          username: parsed.username,
          full_name: parsed.full_name,
          role: parsed.role,
          role_id: roleRow?.id || null,
          is_active: true,
        })
        .select()
        .single();
      if (profErr) throw profErr;
      createdUser = prof;
    } else {
      const { data, error } = await db.rpc('admin_create_user', {
        p_username: parsed.username,
        p_email: email,
        p_password: parsed.password,
        p_full_name: parsed.full_name,
        p_role: parsed.role,
      });
      if (error) throw error;
      createdUser = data;
    }

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'users',
      actionType: 'CREATE_USER',
      entityTable: 'profiles',
      entityId: String(createdUser.id || ''),
      summary: `Created user @${parsed.username} with role ${parsed.role}`,
    });
    res.status(201).json(createdUser);
  })
);

adminRouter.patch(
  '/users/:id',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const parsed = userUpdateSchema.parse(req.body);
    const db = req.db!;
    const { data: targetProf } = await db
      .from('profiles')
      .select('id,role')
      .eq('id', req.params.id)
      .maybeSingle();
    if (!targetProf) throw new AppError(404, 'User not found.');
    const targetIsAdmin = ['admin', 'super_admin'].includes(String(targetProf.role || '').toLowerCase());
    if (targetIsAdmin && ((parsed.role && parsed.role !== 'super_admin') || parsed.is_active === false)) {
      throw new AppError(400, 'You cannot demote or deactivate the sole System Administrator account.');
    }
    if (parsed.role === 'super_admin' && !targetIsAdmin) {
      const { data: existingAdmins } = await db
        .from('profiles')
        .select('id')
        .in('role', ['admin', 'super_admin'])
        .neq('id', req.params.id)
        .limit(1);
      if (existingAdmins && existingAdmins.length > 0) {
        throw new AppError(409, 'Only one System Administrator account is allowed in this system.');
      }
    }
    let updated: Record<string, unknown>;

    if (hasServiceRoleKey()) {
      const adminSb = getAdminOrAnonSupabase();
      if (parsed.new_password || parsed.role) {
        const authPatch: Record<string, unknown> = {};
        if (parsed.new_password) authPatch.password = parsed.new_password;
        if (parsed.role) authPatch.app_metadata = { role: parsed.role };
        await adminSb.auth.admin.updateUserById(req.params.id, authPatch);
      }
      const { data: roleRow } = parsed.role
        ? await adminSb.from('roles').select('id').eq('code', parsed.role).maybeSingle()
        : { data: null };
      const profPatch: Record<string, unknown> = {};
      if (parsed.username !== undefined) profPatch.username = parsed.username;
      if (parsed.full_name !== undefined) profPatch.full_name = parsed.full_name;
      if (parsed.role !== undefined) {
        profPatch.role = parsed.role;
        profPatch.role_id = roleRow?.id || null;
      }
      if (parsed.is_active !== undefined) profPatch.is_active = parsed.is_active;
      const { data: prof, error } = await adminSb.from('profiles').update(profPatch).eq('id', req.params.id).select().single();
      if (error) throw error;
      updated = prof;
    } else {
      const { data, error } = await db.rpc('admin_update_user', {
        p_user_id: req.params.id,
        p_username: parsed.username ?? null,
        p_full_name: parsed.full_name ?? null,
        p_role: parsed.role ?? null,
        p_is_active: parsed.is_active ?? null,
        p_new_password: parsed.new_password || null,
      });
      if (error) throw error;
      updated = data;
    }

    invalidateAuthCache(req.params.id);
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'users',
      actionType: 'UPDATE_USER',
      entityTable: 'profiles',
      entityId: req.params.id,
      summary: `Updated account ${req.params.id}`,
    });
    res.json(updated);
  })
);

adminRouter.delete(
  '/users/:id',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    if (req.params.id === req.user!.id) {
      throw new AppError(400, 'You cannot delete your own Super Admin account.');
    }
    if (hasServiceRoleKey()) {
      const adminSb = getAdminOrAnonSupabase();
      const { error } = await adminSb.auth.admin.deleteUser(req.params.id);
      if (error) throw error;
    } else {
      const { error } = await db.rpc('admin_delete_user', { p_user_id: req.params.id });
      if (error) throw error;
    }
    invalidateAuthCache(req.params.id);
    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'users',
      actionType: 'DELETE_USER',
      entityTable: 'profiles',
      entityId: req.params.id,
      summary: `Deleted user account ${req.params.id}`,
    });
    res.status(204).send();
  })
);

/* ==================== AUDIT TRAIL ==================== */
adminRouter.get(
  '/audit-logs',
  requireAuth,
  requireRoles('super_admin'),
  asyncHandler(async (req, res) => {
    const db = req.db!;
    let query = db.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200);
    if (req.query.module) query = query.eq('module_name', String(req.query.module));
    if (req.query.action) query = query.eq('action_type', String(req.query.action));
    const { data, error } = await query;
    if (error) throw error;
    res.json(data || []);
  })
);
