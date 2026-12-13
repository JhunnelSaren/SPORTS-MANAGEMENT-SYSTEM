import type { NextFunction, Request, Response } from 'express';
import { getAuthSupabase, getScopedSupabase } from '../config/supabase.js';
import { type CanonicalRole, normalizeRole } from '../types/auth.js';
import { AppError } from './errorHandler.js';

interface CacheEntry {
  expiresAt: number;
  user: Express.Request['user'];
}

const AUTH_CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 10_000;

export function invalidateAuthCache(userId?: string) {
  if (!userId) {
    AUTH_CACHE.clear();
    return;
  }
  for (const [token, entry] of AUTH_CACHE.entries()) {
    if (entry.user?.id === userId) AUTH_CACHE.delete(token);
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return next(new AppError(401, 'Authentication required. Provide a valid Bearer token.'));
    }

    const cached = AUTH_CACHE.get(token);
    if (cached && cached.expiresAt > Date.now() && cached.user) {
      if (!cached.user.isActive) {
        return next(new AppError(403, 'This account has been deactivated by an administrator.'));
      }
      req.user = cached.user;
      req.db = getScopedSupabase(token);
      return next();
    }

    const authClient = getAuthSupabase();
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data?.user) {
      return next(new AppError(401, 'Invalid or expired authentication session.'));
    }

    const scoped = getScopedSupabase(token);
    const { data: profile, error: profErr } = await scoped
      .from('profiles')
      .select('id,email,username,full_name,avatar_url,role,role_id,is_active')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profErr) {
      return next(new AppError(401, 'Unable to load authenticated user profile.'));
    }

    if (profile && profile.is_active === false) {
      return next(new AppError(403, 'This account has been deactivated by an administrator.'));
    }

    const rawRole = profile?.role || 'student_athlete';
    const canonical = normalizeRole(rawRole);

    // Load role permissions directly from PostgreSQL (never trust client claims)
    let permissions: string[] = [];
    const { data: roleRow } = await scoped
      .from('roles')
      .select('id')
      .eq('code', canonical)
      .maybeSingle();

    if (roleRow?.id) {
      const { data: rpRows } = await scoped
        .from('role_permissions')
        .select('permissions(code)')
        .eq('role_id', roleRow.id);
      if (Array.isArray(rpRows)) {
        permissions = rpRows
          .map((row: unknown) => {
            const r = row as { permissions?: { code?: string } | Array<{ code?: string }> };
            if (Array.isArray(r.permissions)) return r.permissions[0]?.code;
            return r.permissions?.code;
          })
          .filter((c): c is string => Boolean(c));
      }
    }

    const ctx: NonNullable<Express.Request['user']> = {
      id: data.user.id,
      email: profile?.email || data.user.email || '',
      username: profile?.username || (data.user.email ? data.user.email.split('@')[0] : 'user'),
      fullName: profile?.full_name || data.user.email || 'User',
      avatarUrl: profile?.avatar_url || null,
      role: canonical,
      rawRole,
      isActive: profile?.is_active !== false,
      permissions,
      accessToken: token,
    };

    AUTH_CACHE.set(token, { expiresAt: Date.now() + CACHE_TTL_MS, user: ctx });
    req.user = ctx;
    req.db = scoped;
    return next();
  } catch (err) {
    return next(err);
  }
}

export function requireRoles(...allowedRoles: CanonicalRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required.'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        new AppError(
          403,
          `Access denied. Role '${req.user.role}' is not authorized for this resource.`
        )
      );
    }
    return next();
  };
}

export function requirePermission(permissionCode: string) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required.'));
    }
    if (req.user.role === 'super_admin' || req.user.permissions.includes(permissionCode)) {
      return next();
    }
    return next(new AppError(403, `Missing required permission: ${permissionCode}`));
  };
}
