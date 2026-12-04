/**
 * Shared helpers for standalone login.html and register.html pages.
 */

import {
  clearRuntimeConfig,
  getAppConfig,
  isSupabaseConfigured,
  saveRuntimeConfig,
} from '../config.js';
import {
  getActiveAuthContext,
  initColorSchemeController,
  initModalDismissFallback,
  resetSupabaseClientCache,
} from '../auth.js';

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
  let apiText = 'Server offline';
  try {
    const res = await fetch(`${cfg.API_BASE_URL}/api/health`);
    if (res.ok) {
      const data = await res.json();
      apiText = data.supabase_configured ? 'Server & Database Ready' : 'Server Ready';
    }
  } catch {
    apiText = 'Server not started (Demo Mode works anytime)';
  }

  if (sbReady) {
    badgeEl.textContent = 'Online Mode Ready';
    badgeEl.className = 'badge badge-success';
  } else {
    badgeEl.textContent = 'Demo Mode Available';
    badgeEl.className = 'badge badge-warning';
  }
  hintEl.textContent = apiText;
}

export async function initAuthPageChrome() {
  initColorSchemeController();
  initModalDismissFallback();

  // Redirect signed-in real users straight to the dashboard
  const ctx = await getActiveAuthContext();
  if (ctx.isAuthenticated && !ctx.isDemo) {
    window.location.replace('./dashboard.html');
    return false;
  }

  refreshAuthConnectionStatus();

  // Password reveal buttons
  document.querySelectorAll('.toggle-password-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.setAttribute('aria-pressed', String(show));
      btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      btn.textContent = show ? 'Hide' : 'Show';
    });
  });

  // Inline accessibility validation state
  document.querySelectorAll('input[data-error]').forEach((el) => {
    el.setAttribute('aria-invalid', 'false');
    el.addEventListener('blur', () => {
      el.setAttribute('aria-invalid', String(el.matches(':user-invalid')));
    });
    el.addEventListener('input', () => {
      if (el.validity.valid) el.setAttribute('aria-invalid', 'false');
    });
  });

  // Advanced Connection Settings dialog
  const cfgDialog = document.getElementById('config-dialog');
  document.getElementById('open-config-btn')?.addEventListener('click', () => {
    const cfg = getAppConfig();
    document.getElementById('cfg-supabase-url').value = cfg.SUPABASE_URL;
    document.getElementById('cfg-supabase-key').value = cfg.SUPABASE_ANON_KEY;
    document.getElementById('cfg-api-url').value = cfg.API_BASE_URL;
    cfgDialog?.showModal();
  });

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => document.getElementById(btn.dataset.closeDialog)?.close());
  });

  document.getElementById('config-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    saveRuntimeConfig({
      SUPABASE_URL: form.supabase_url.value,
      SUPABASE_ANON_KEY: form.supabase_anon_key.value,
      API_BASE_URL: form.api_base_url.value,
    });
    resetSupabaseClientCache();
    cfgDialog?.close();
    refreshAuthConnectionStatus();
    showAuthFeedback('Connection settings saved in browser.', 'success');
  });

  document.getElementById('reset-config-btn')?.addEventListener('click', () => {
    clearRuntimeConfig();
    resetSupabaseClientCache();
    cfgDialog?.close();
    refreshAuthConnectionStatus();
    showAuthFeedback('Reset connection settings to client/js/config.js defaults.', 'info');
  });

  return true;
}
