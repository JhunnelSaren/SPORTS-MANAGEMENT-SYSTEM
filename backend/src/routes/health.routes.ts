import { Router } from 'express';
import {
  env,
  getDbHost,
  getProjectRef,
  hasDatabaseUrl,
  hasServiceRoleKey,
  isSupabaseConfigured,
} from '../config/env.js';
import { getAdminOrAnonSupabase, getPgPool } from '../config/supabase.js';
import { asyncHandler } from '../middleware/errorHandler.js';

export const healthRouter = Router();

healthRouter.get(
  '/health',
  asyncHandler(async (_req, res) => {
    let databaseConnected = false;
    let pgDirectConnected = false;
    let dbError: string | undefined;

    if (isSupabaseConfigured()) {
      try {
        const sb = getAdminOrAnonSupabase();
        const { error } = await sb.from('system_settings').select('id').limit(1);
        if (!error) databaseConnected = true;
        else dbError = error.message;
      } catch (err) {
        dbError = (err as Error).message;
      }
    }

    const pool = getPgPool();
    if (pool) {
      try {
        await pool.query('SELECT 1');
        pgDirectConnected = true;
        databaseConnected = true;
      } catch {
        // Optional IPv6 / Pooler note if unreachable locally
      }
    }

    res.json({
      status: 'ok',
      service: 'sc-sms-express-api',
      node_env: env.nodeEnv,
      supabase_configured: isSupabaseConfigured(),
      service_role_configured: hasServiceRoleKey(),
      pg_direct_configured: hasDatabaseUrl(),
      pg_direct_connected: pgDirectConnected,
      database_connected: databaseConnected,
      project_ref: getProjectRef(),
      db_host: getDbHost(),
      storage_bucket: env.storageBucket,
      ...(dbError && !databaseConnected ? { database_error: dbError } : {}),
    });
  })
);
