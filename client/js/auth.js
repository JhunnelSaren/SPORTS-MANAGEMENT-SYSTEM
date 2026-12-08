/**
 * Supabase Auth session management & 3-Role RBAC helpers (Admin, Scorekeeper, Athlete).
 * Supports signing in with username (e.g. "admin", "scorekeeper", "athlete") OR email.
 * Demo Mode removed — uses real Supabase Authentication cleanly.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getAppConfig, isSupabaseConfigured, ROLE_META } from './config.js';

let cachedClient = null;
let cachedKeySignature = '';

export function getSupabaseClient() {
  if (!isSupabaseConfigured()) return null;
  const cfg = getAppConfig();
  const sig = `${cfg.SUPABASE_URL}|${cfg.SUPABASE_ANON_KEY}`;
  if (!cachedClient || cachedKeySignature !== sig) {
    cachedClient = createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
    cachedKeySignature = sig;
  }
  return cachedClient;
}

export function resetSupabaseClientCache() {
  cachedClient = null;
  cachedKeySignature = '';
}

async function resolveIdentifierToEmail(identifier) {
  const cleaned = String(identifier || '').trim().toLowerCase();
  if (!cleaned) {
    throw new Error('Please enter your username or email.');
  }

  const cfg = getAppConfig();
  // 1. Try FastAPI resolver first
  try {
    const res = await fetch(`${cfg.API_BASE_URL}/api/auth/resolve-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ identifier: cleaned }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.email) return data.email;
    } else if (res.status === 403 || res.status === 404) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.detail || 'Username not found or account disabled.');
    }
  } catch (err) {
    // Re-throw explicit auth validation errors; fall through to Supabase RPC on network errors
    if (err && /not found|deactivated|disabled/i.test(err.message || '')) {
      throw err;
    }
  }

  // 2. Fallback to direct Supabase RPC
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase.rpc('resolve_login_email', { p_identifier: cleaned });
    if (error) {
      if (/ACCOUNT_DISABLED/i.test(error.message || '')) {
        throw new Error('This account has been deactivated by an administrator.');
      }
    } else if (data) {
      return String(data);
    } else if (!cleaned.includes('@')) {
      throw new Error('Username not found. Check your username or email and try again.');
    }
  }

  if (cleaned.includes('@')) return cleaned;
  throw new Error('Username not found. Check your username or email and try again.');
}

export async function signInWithIdentifier(identifier, password) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase configuration is missing. Check Server & Database Settings.');
  }
  const email = await resolveIdentifierToEmail(identifier);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    throw new Error('Invalid username/email or password.');
  }
  return data;
}

export const signInWithEmail = signInWithIdentifier;

export async function signUpWithEmail({ fullName, username, email, password, role }) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase configuration is missing. Check Server & Database Settings.');
  }
  const safeRole = ROLE_META[role] ? role : 'athlete';
  const cleanUsername = String(username || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '');

  const { data, error } = await supabase.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: {
        full_name: fullName.trim(),
        username: cleanUsername || undefined,
        role: safeRole,
      },
    },
  });
  if (error) throw error;
  return data;
}

export async function getActiveAuthContext() {
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data, error } = await supabase.auth.getSession();
    if (!error && data?.session?.user) {
      const sbUser = data.session.user;
      let profile = null;
      const { data: profData, error: profErr } = await supabase
        .from('profiles')
        .select('id, username, email, full_name, role, is_active, avatar_url')
        .eq('id', sbUser.id)
        .maybeSingle();

      if (!profErr && profData) {
        profile = profData;
      } else {
        const { data: fallbackProf } = await supabase
          .from('profiles')
          .select('id, email, full_name, role, avatar_url')
          .eq('id', sbUser.id)
          .maybeSingle();
        if (fallbackProf) profile = fallbackProf;
      }

      if (profile && profile.is_active === false) {
        await supabase.auth.signOut();
        return { isAuthenticated: false, accessToken: null, user: null };
      }

      const rawRole = profile?.role || sbUser.user_metadata?.role || 'athlete';
      const role = ROLE_META[rawRole] ? rawRole : 'athlete';
      const fullName = profile?.full_name || sbUser.user_metadata?.full_name || sbUser.email;
      const username =
        profile?.username ||
        sbUser.user_metadata?.username ||
        (sbUser.email ? sbUser.email.split('@')[0] : 'user');
      return {
        isAuthenticated: true,
        accessToken: data.session.access_token,
        user: {
          id: sbUser.id,
          username,
          email: profile?.email || sbUser.email,
          role,
          full_name: fullName,
          avatar_url: profile?.avatar_url || null,
          is_active: profile?.is_active !== false,
        },
      };
    }
  }

  return {
    isAuthenticated: false,
    accessToken: null,
    user: null,
  };
}

export async function signOutAll() {
  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
}

export function hasAnyRole(userRole, allowedRoles) {
  if (!userRole) return false;
  return allowedRoles.includes(userRole);
}

/**
 * Light / Dark theme controller (defaults cleanly to light Ice-Mist mode).
 */
export function initColorSchemeController(toggleSelector = '#theme-toggle-btn') {
  const root = document.documentElement;
  const apply = (theme) => {
    const val = theme === 'dark' ? 'dark' : 'light';
    root.dataset.theme = val;
    try {
      localStorage.setItem('sp_theme', val);
    } catch {
      // ignore storage failure
    }
    document.querySelectorAll(toggleSelector).forEach((btn) => {
      btn.setAttribute('aria-pressed', String(val === 'dark'));
      btn.title = val === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    });
  };

  let saved = 'light';
  try {
    saved = localStorage.getItem('sp_theme') || 'light';
  } catch {
    saved = 'light';
  }
  apply(saved);

  document.querySelectorAll(toggleSelector).forEach((btn) => {
    btn.addEventListener('click', () => {
      apply(root.dataset.theme === 'dark' ? 'light' : 'dark');
    });
  });
}

export function initModalDismissFallback(root = document) {
  const supportsClosedBy = 'closedBy' in HTMLDialogElement.prototype;
  root.querySelectorAll('dialog').forEach((dialog) => {
    if (dialog.dataset.modalInitialized === 'true') return;
    dialog.dataset.modalInitialized = 'true';

    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });

    if (!supportsClosedBy && dialog.getAttribute('closedby') === 'any') {
      let pressedOutside = false;
      const isOutside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e)) dialog.close();
      });
    }
  });
}
