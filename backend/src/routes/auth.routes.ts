import { Router } from 'express';
import { getAuthSupabase } from '../config/supabase.js';
import { requireAuth } from '../middleware/auth.js';
import { AppError, asyncHandler } from '../middleware/errorHandler.js';
import { resolveLoginSchema } from '../validators/schemas.js';

export const authRouter = Router();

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
