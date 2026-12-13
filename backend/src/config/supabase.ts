import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Pool } from 'pg';
import { env, hasDatabaseUrl, hasServiceRoleKey, isSupabaseConfigured } from './env.js';

let authClient: SupabaseClient | null = null;
let serviceClient: SupabaseClient | null = null;
let pgPool: Pool | null = null;

export function getAuthSupabase(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase configuration is missing. Set SUPABASE_URL and SUPABASE_ANON_KEY.');
  }
  if (!authClient) {
    authClient = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return authClient;
}

export function getAdminOrAnonSupabase(): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase configuration is missing.');
  }
  if (hasServiceRoleKey()) {
    if (!serviceClient) {
      serviceClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    }
    return serviceClient;
  }
  return getAuthSupabase();
}

export function getScopedSupabase(accessToken?: string | null): SupabaseClient {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase configuration is missing.');
  }
  if (hasServiceRoleKey() && !accessToken) {
    return getAdminOrAnonSupabase();
  }
  if (!accessToken) {
    return getAuthSupabase();
  }
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}

export function getPgPool(): Pool | null {
  if (!hasDatabaseUrl()) return null;
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: env.databaseUrl,
      ssl: { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 20000,
    });
  }
  return pgPool;
}
