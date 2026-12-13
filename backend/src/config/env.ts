import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_ENV = path.resolve(__dirname, '../../../.env');
const LOCAL_ENV = path.resolve(__dirname, '../../.env');

if (fs.existsSync(ROOT_ENV)) dotenv.config({ path: ROOT_ENV, override: false });
if (fs.existsSync(LOCAL_ENV)) dotenv.config({ path: LOCAL_ENV, override: false });
dotenv.config({ override: false });

function parseProjectRef(url: string): string | null {
  try {
    const hostname = new URL(url).hostname;
    return hostname.endsWith('.supabase.co') ? hostname.split('.')[0] : null;
  } catch {
    return null;
  }
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 5000),
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabaseAnonKey: (process.env.SUPABASE_ANON_KEY || '').trim(),
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  storageBucket: (process.env.SUPABASE_STORAGE_BUCKET || 'sports-media').trim(),
  corsOrigins: (
    process.env.CORS_ORIGINS ||
    'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5500,http://127.0.0.1:5500'
  )
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};

export function isSupabaseConfigured(): boolean {
  return (
    Boolean(env.supabaseUrl) &&
    Boolean(env.supabaseAnonKey) &&
    !env.supabaseUrl.includes('your-project-ref') &&
    !env.supabaseAnonKey.includes('your-supabase-anon-key')
  );
}

export function hasServiceRoleKey(): boolean {
  return (
    Boolean(env.supabaseServiceRoleKey) &&
    !env.supabaseServiceRoleKey.includes('your-supabase-service-role-key')
  );
}

export function hasDatabaseUrl(): boolean {
  return (
    Boolean(env.databaseUrl) &&
    !env.databaseUrl.includes('[YOUR-DATABASE-PASSWORD]') &&
    !env.databaseUrl.includes('your-password')
  );
}

export function getProjectRef(): string | null {
  return parseProjectRef(env.supabaseUrl);
}

export function getDbHost(): string | null {
  if (hasDatabaseUrl()) {
    try {
      return new URL(env.databaseUrl).hostname;
    } catch {
      return null;
    }
  }
  const ref = getProjectRef();
  return ref ? `db.${ref}.supabase.co` : null;
}
