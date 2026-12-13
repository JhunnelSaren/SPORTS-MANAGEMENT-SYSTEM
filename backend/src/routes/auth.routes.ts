import { Router } from 'express';
import { getAuthSupabase } from '../config/supabase.js';
import { invalidateAuthCache, requireAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { writeAuditLog } from '../services/auditService.js';
import { resolveLoginSchema, userProfileSelfSchema } from '../validators/schemas.js';

export const authRouter = Router();

authRouter.get(
  '/branding',
  asyncHandler(async (_req, res) => {
    const sb = getAuthSupabase();
    const { data, error } = await sb.rpc('get_public_branding');
    if (error || !data) {
      return res.json({
        school_name: 'School / College Sports Department',
        system_name: 'SC-SMS Sports Management System',
        school_logo_url: null,
        login_logo_url: null,
        login_heading: 'PLEASE LOG IN',
        login_description: 'School & College Sports Portal — Sign in with your institutional credentials.',
        dashboard_header_label: 'SC-SMS',
        primary_color: '#142B4A',
        secondary_color: '#2563EB',
        accent_color: '#F59E0B',
      });
    }
    res.json(data);
  })
);

authRouter.post(
  '/resolve-login',
  asyncHandler(async (req, res) => {
    const { identifier } = resolveLoginSchema.parse(req.body);
    const cleaned = identifier.trim().toLowerCase();
    const sb = getAuthSupabase();
    const { data, error } = await sb.rpc('resolve_login_email', { p_identifier: cleaned });
    if (error) {
      if (/ACCOUNT_DISABLED/i.test(error.message)) {
        throw new AppError(403, 'This account has been deactivated by an administrator.');
      }
      throw new AppError(400, error.message);
    }
    if (!data) {
      if (cleaned.includes('@')) {
        return res.json({ email: cleaned });
      }
      throw new AppError(404, 'Username not found. Check your username or email.');
    }
    res.json({ email: String(data) });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    res.json({ user: req.user });
  })
);

// Universal profile view & photo update for ALL authenticated users (Admin, Scorekeeper, Coordinator, Coach, Athlete, Equipment, Medical)
authRouter.get(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = req.db!;
    const [{ data: profile }, { data: athlete }] = await Promise.all([
      db.from('profiles').select('id,username,email,full_name,avatar_url,role,is_active').eq('id', req.user!.id).maybeSingle(),
      db.from('athletes').select('*').eq('profile_id', req.user!.id).eq('is_archived', false).maybeSingle(),
    ]);
    let teams: unknown[] = [];
    if (athlete?.id) {
      const { data: tmRows } = await db
        .from('team_members')
        .select('*, teams(id,name,division,sport_id,tournament_id,logo_url)')
        .eq('athlete_id', athlete.id);
      teams = tmRows || [];
    }
    res.json({
      profile: profile || {
        id: req.user!.id,
        username: req.user!.username,
        email: req.user!.email,
        full_name: req.user!.fullName,
        avatar_url: req.user!.avatarUrl || null,
      },
      athlete: athlete || null,
      teams,
    });
  })
);

authRouter.put(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = userProfileSelfSchema.parse(req.body);
    const db = req.db!;
    const { data: updated, error } = await db
      .from('profiles')
      .update({
        full_name: parsed.full_name,
        avatar_url: parsed.avatar_url || null,
      })
      .eq('id', req.user!.id)
      .select('id,username,email,full_name,avatar_url,role')
      .single();
    if (error) throw error;

    invalidateAuthCache(req.user!.id);

    await writeAuditLog({
      db,
      user: req.user,
      moduleName: 'users',
      actionType: 'PROFILE_UPDATE',
      entityTable: 'profiles',
      entityId: req.user!.id,
      summary: `Updated profile details & photo for @${req.user!.username}`,
    });

    res.json({ profile: updated });
  })
);
