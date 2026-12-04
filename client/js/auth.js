/**
 * Supabase Auth session management, role verification, Demo Sandbox switcher,
 * and theme/modal accessibility utilities.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getAppConfig, isSupabaseConfigured, ROLE_META } from './config.js';

let cachedClient = null;
let cachedKeySignature = '';

const DEMO_SESSION_KEY = 'sms_demo_session';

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

export function enterDemoSession(role = 'admin', fullName = '') {
  const validRole = ROLE_META[role] ? role : 'athlete';
  const session = {
    isDemo: true,
    user: {
      id: `demo-${validRole}-001`,
      email: `${validRole}@demo.sports.local`,
      role: validRole,
      full_name: fullName || `Demo ${ROLE_META[validRole].label}`,
    },
  };
  localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(session));
  return session;
}

export function getDemoSession() {
  try {
    const raw = localStorage.getItem(DEMO_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function clearDemoSession() {
  localStorage.removeItem(DEMO_SESSION_KEY);
}

export async function signInWithEmail(email, password) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured yet. Add your project keys or use Demo Sandbox.');
  }
  clearDemoSession();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail({ fullName, email, password, role }) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase is not configured yet. Add your project keys or use Demo Sandbox.');
  }
  clearDemoSession();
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
      if (profData) {
        profile = profData;
      }
      const role = profile?.role || sbUser.user_metadata?.role || 'athlete';
      const fullName = profile?.full_name || sbUser.user_metadata?.full_name || sbUser.email;
      return {
        isAuthenticated: true,
        isDemo: false,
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

  const demo = getDemoSession();
  if (demo?.user) {
    return {
      isAuthenticated: true,
      isDemo: true,
      accessToken: null,
      user: demo.user,
    };
  }

  return {
    isAuthenticated: false,
    isDemo: false,
    accessToken: null,
    user: null,
  };
}

export async function signOutAll() {
  clearDemoSession();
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
 * Color scheme toggle helper honoring system default ('light dark') plus overrides.
 */
export function initColorSchemeController(buttonsSelector = '[data-theme-choice]') {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const buttons = document.querySelectorAll(buttonsSelector);
  if (!meta) return;

  const syncButtons = () => {
    let stored = null;
    try {
      stored = localStorage.getItem('color-scheme');
    } catch {
      stored = null;
    }
    const active = stored === 'light' || stored === 'dark' ? stored : 'system';
    buttons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.themeChoice === active ? 'true' : 'false');
    });
  };

  const applyChoice = (choice) => {
    try {
      if (choice === 'light' || choice === 'dark') {
        localStorage.setItem('color-scheme', choice);
        meta.content = choice;
      } else {
        localStorage.removeItem('color-scheme');
        meta.content = 'light dark';
      }
    } catch {
      meta.content = choice === 'light' || choice === 'dark' ? choice : 'light dark';
    }
    syncButtons();
  };

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => applyChoice(btn.dataset.themeChoice));
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') {
      meta.content = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'light dark';
      syncButtons();
    }
  });

  syncButtons();
}

/**
 * Enable Safari light-dismiss fallback on all <dialog closedby="any"> elements
 * and reset returnValue safely on close.
 */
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
