/**
 * Supabase Auth session management & 3-Role RBAC helpers (Admin, Scorekeeper, Athlete).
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

export async function signInWithEmail(email, password) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase configuration is missing. Check Server & Database Settings.');
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail({ fullName, email, password, role }) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase configuration is missing. Check Server & Database Settings.');
  }
  const safeRole = ROLE_META[role] ? role : 'athlete';
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName.trim(),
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
      const { data: profData } = await supabase
        .from('profiles')
        .select('id, email, full_name, role, avatar_url')
        .eq('id', sbUser.id)
        .maybeSingle();
      if (profData) profile = profData;

      const rawRole = profile?.role || sbUser.user_metadata?.role || 'athlete';
      const role = ROLE_META[rawRole] ? rawRole : 'athlete';
      const fullName = profile?.full_name || sbUser.user_metadata?.full_name || sbUser.email;
      return {
        isAuthenticated: true,
        accessToken: data.session.access_token,
        user: {
          id: sbUser.id,
          email: profile?.email || sbUser.email,
          role,
          full_name: fullName,
          avatar_url: profile?.avatar_url || null,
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
