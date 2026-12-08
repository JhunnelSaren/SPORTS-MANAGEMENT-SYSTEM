/**
 * Login Module Controller (client/login.html) — Real Auth Only
 */

import { signInWithEmail } from '../auth.js';
import { initAuthPageChrome, showAuthFeedback } from './auth-shared.js';

const ready = await initAuthPageChrome();
if (ready) {
  document.getElementById('signin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.querySelector(':invalid')?.focus();
      return;
    }

    const btn = document.getElementById('signin-submit');
    btn.disabled = true;
    btn.textContent = 'Signing in...';
    try {
      await signInWithEmail(form.email.value.trim(), form.password.value);
      window.location.href = './dashboard.html';
    } catch (err) {
      showAuthFeedback(err.message || 'Sign in failed. Verify your email and password.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign In';
    }
  });
}
