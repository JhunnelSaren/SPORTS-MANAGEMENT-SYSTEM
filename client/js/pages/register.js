/**
 * Registration Module Controller (client/register.html)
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
        email: form.email.value.trim(),
        password: form.password.value,
        role: form.role.value,
      });
      if (res.session) {
        window.location.href = './dashboard.html';
      } else {
        showAuthFeedback(
          'Account created! Check your email to confirm your address, then sign in on the Sign In page.',
          'success'
        );
        form.reset();
      }
    } catch (err) {
      showAuthFeedback(err.message || 'Could not create account.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create My Account';
    }
  });
}
