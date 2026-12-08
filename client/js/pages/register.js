/**
 * Registration Module Controller (client/register.html) — Username + 3 Roles Only
 */

import { signUpWithEmail } from '../auth.js';
import { initAuthPageChrome, showAuthFeedback } from './auth-shared.js';

const ready = await initAuthPageChrome();
if (ready) {
  document.getElementById('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      form.querySelector(':invalid')?.focus();
      return;
    }

    const btn = document.getElementById('register-submit');
    btn.disabled = true;
    btn.textContent = 'Creating account...';
    try {
      const res = await signUpWithEmail({
        fullName: form.full_name.value,
        username: form.username.value,
        email: form.email.value.trim(),
        password: form.password.value,
        role: form.role.value,
      });
      if (res.session) {
        window.location.href = './dashboard.html';
      } else {
        showAuthFeedback(
          'Account registered! Confirm your email (or ask an Admin to create/confirm accounts directly in User Management), then sign in with your username.',
          'success'
        );
        form.reset();
      }
    } catch (err) {
      showAuthFeedback(err.message || 'Could not create account.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create Account';
    }
  });
}
