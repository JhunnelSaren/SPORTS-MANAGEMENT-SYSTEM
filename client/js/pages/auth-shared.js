/**
 * Shared auth page chrome for login.html and register.html (no Demo Mode).
 */

import {
  clearRuntimeConfig,
  getAppConfig,
  isSupabaseConfigured,
  saveRuntimeConfig,
} from '../config.js';
import { fetchPublicLoginSettings } from '../api.js';
import {
  getActiveAuthContext,
  initColorSchemeController,
  initModalDismissFallback,
  resetSupabaseClientCache,
} from '../auth.js';

export async function applyEditableLoginCopy() {
  const cfg = await fetchPublicLoginSettings();
  if (!cfg) return;
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el && typeof val === 'string' && val.trim() !== '') {
      el.textContent = val;
    }
  };
  setText('login-brand-name', cfg.brand_name);
  setText('login-hero-title', cfg.hero_title);
  setText('login-hero-desc', cfg.hero_description);
  setText('login-f1-title', cfg.feature_1_title);
  setText('login-f1-body', cfg.feature_1_body);
  setText('login-f2-title', cfg.feature_2_title);
  setText('login-f2-body', cfg.feature_2_body);
  setText('login-f3-title', cfg.feature_3_title);
  setText('login-f3-body', cfg.feature_3_body);
  setText('login-hero-footer', cfg.hero_footer);
  setText('login-form-title', cfg.form_title);
  setText('login-form-subtitle', cfg.form_subtitle);
  setText('reg-hero-title', cfg.register_title);
  setText('reg-hero-desc', cfg.register_description);

  // Hide individual feature cards cleanly if admin clears both title and body
  [1, 2, 3].forEach((n) => {
    const card = document.getElementById(`login-f${n}-card`);
    if (card) {
      const hasContent = Boolean((cfg[`feature_${n}_title`] || '').trim() || (cfg[`feature_${n}_body`] || '').trim());
      card.hidden = !hasContent;
    }
  });

  if (cfg.brand_name) {
    const pagePrefix = document.title.split('|')[0]?.trim() || 'Sign In';
    document.title = `${pagePrefix} | ${cfg.brand_name}`;
  }
}

export function showAuthFeedback(message, type = 'info') {
  const feedbackEl = document.getElementById('auth-feedback');
  if (!feedbackEl) return;
  feedbackEl.textContent = message;
  feedbackEl.className = `status-banner ${type === 'error' ? 'error' : type === 'success' ? 'success' : ''}`;
  feedbackEl.hidden = false;
}

export async function refreshAuthConnectionStatus() {
  const cfg = getAppConfig();
  const badgeEl = document.getElementById('connection-status-label');
  const hintEl = document.getElementById('api-status-hint');
  if (!badgeEl || !hintEl) return;

  const sbReady = isSupabaseConfigured();
  let apiText = 'API Server offline';
  let allHealthy = sbReady;
  try {
    const res = await fetch(`${cfg.API_BASE_URL}/api/health`);
    if (res.ok) {
      const data = await res.json();
      if (data.database_connected) {
        apiText = `PostgreSQL Connected · ${data.db_host || 'Supabase'}`;
        allHealthy = sbReady;
      } else if (data.supabase_configured) {
        apiText = `API online · Database unreachable (${data.db_host || 'check Supabase'})`;
        allHealthy = false;
      } else {
        apiText = 'API Connected (Database Setup Needed)';
        allHealthy = false;
      }
    } else {
      allHealthy = false;
    }
  } catch {
    apiText = 'Start backend via: npm run dev';
    allHealthy = false;
  }

  badgeEl.textContent = allHealthy ? 'Live Connected' : 'Setup Needed';
  badgeEl.className = allHealthy ? 'badge badge-mint' : 'badge badge-warning';
  hintEl.textContent = apiText;
}

export async function initAuthPageChrome() {
  initColorSchemeController('#auth-theme-toggle');
  initModalDismissFallback();

  const ctx = await getActiveAuthContext();
  if (ctx.isAuthenticated) {
    window.location.replace('./dashboard.html');
    return false;
  }

  refreshAuthConnectionStatus();
  applyEditableLoginCopy();

  document.querySelectorAll('.toggle-password-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Hide' : 'Show';
      btn.setAttribute('aria-pressed', String(show));
    });
  });

  document.querySelectorAll('input[data-error]').forEach((el) => {
    el.setAttribute('aria-invalid', 'false');
    el.addEventListener('blur', () => el.setAttribute('aria-invalid', String(el.matches(':user-invalid'))));
    el.addEventListener('input', () => {
      if (el.validity.valid) el.setAttribute('aria-invalid', 'false');
    });
  });

  const cfgDialog = document.getElementById('config-dialog');
  document.getElementById('open-config-btn')?.addEventListener('click', () => {
    const cfg = getAppConfig();
    document.getElementById('cfg-supabase-url').value = cfg.SUPABASE_URL;
    document.getElementById('cfg-supabase-key').value = cfg.SUPABASE_ANON_KEY;
    document.getElementById('cfg-api-url').value = cfg.API_BASE_URL;
    cfgDialog?.showModal();
  });

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeDialog)?.close();
    });
  });

  document.getElementById('config-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    saveRuntimeConfig({
      SUPABASE_URL: document.getElementById('cfg-supabase-url').value,
      SUPABASE_ANON_KEY: document.getElementById('cfg-supabase-key').value,
      API_BASE_URL: document.getElementById('cfg-api-url').value,
    });
    resetSupabaseClientCache();
    cfgDialog?.close();
    refreshAuthConnectionStatus();
  applyEditableLoginCopy();
    showAuthFeedback('Server and Supabase connection settings saved.', 'success');
  });

  document.getElementById('reset-config-btn')?.addEventListener('click', () => {
    clearRuntimeConfig();
    resetSupabaseClientCache();
    cfgDialog?.close();
    refreshAuthConnectionStatus();
  applyEditableLoginCopy();
    showAuthFeedback('Restored default connection settings.', 'info');
  });

  return true;
}
