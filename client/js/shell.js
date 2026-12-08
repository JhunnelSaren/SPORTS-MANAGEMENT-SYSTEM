/**
 * Minimal Top Pill Navigation Shell (5 clean modules, matching the Ultraleads layout).
 */

import { ROLE_META } from './config.js';
import {
  getActiveAuthContext,
  initColorSchemeController,
  initModalDismissFallback,
  signOutAll,
} from './auth.js';
import { createApiClient } from './api.js';
import { loadAllData, setViewRenderer, state } from './state.js';
import { closeModal, esc, getViewContainer, initSortableTables, toast } from './ui.js';

const NAV_ITEMS = [
  { id: 'dashboard', href: './dashboard.html', label: 'Dashboard' },
  { id: 'events', href: './events.html', label: 'Events' },
  { id: 'matches', href: './matches.html', label: 'Matches' },
  { id: 'rosters', href: './rosters.html', label: 'Rosters' },
  { id: 'operations', href: './operations.html', label: 'Operations' },
];

const BRAND_SVG = `
  <svg class="brand-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <polygon points="4,28 24,6 22,22" fill="#24b3d8"/>
    <polygon points="10,30 22,22 32,30" fill="#113b67"/>
  </svg>
`;

function renderTopbarHtml(activePage) {
  const navLinks = NAV_ITEMS.map(
    (item) =>
      `<a class="nav-pill" href="${item.href}" ${item.id === activePage ? 'aria-current="page"' : ''}>${esc(item.label)}</a>`
  ).join('');

  return `
    <a class="brand-lockup" href="./dashboard.html">
      ${BRAND_SVG}
      <span>SportPulse</span>
    </a>

    <button type="button" id="mobile-nav-btn" class="btn btn-secondary btn-sm mobile-nav-toggle" aria-expanded="false" aria-controls="primary-pill-nav">
      &#9776; Menu
    </button>

    <nav id="primary-pill-nav" class="top-nav-pills" aria-label="Primary Navigation">
      ${navLinks}
    </nav>

    <div class="topbar-right">
      <a class="icon-circle-btn" href="./operations.html#audit" title="Notices &amp; Audit History" aria-label="Notices and Audit History">&#128276;</a>
      <button type="button" id="theme-toggle-btn" class="icon-circle-btn" aria-pressed="false" title="Toggle Dark Mode" aria-label="Toggle color theme">&#9788;</button>
      <div class="user-profile-chip">
        <span class="avatar-circle" id="user-initials">SP</span>
        <div class="user-chip-meta">
          <div class="user-chip-name" id="user-name-label">User</div>
          <div class="user-chip-role" id="user-role-label">Member</div>
        </div>
      </div>
      <button type="button" id="signout-btn" class="btn btn-secondary btn-sm">Sign Out</button>
    </div>
  `;
}

export async function initModulePage({ activePage, render, actions = {} }) {
  const topbarEl = document.getElementById('app-topbar');
  if (topbarEl) topbarEl.innerHTML = renderTopbarHtml(activePage);

  initColorSchemeController('#theme-toggle-btn');
  initModalDismissFallback();
  document.getElementById('dynamic-modal-close')?.addEventListener('click', closeModal);

  const auth = await getActiveAuthContext();
  if (!auth.isAuthenticated) {
    window.location.replace('./login.html');
    return;
  }

  state.auth = auth;
  state.api = createApiClient(auth);

  const roleMeta = ROLE_META[auth.user.role] || ROLE_META.athlete;
  const initials = (auth.user.full_name || 'U')
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const initialsEl = document.getElementById('user-initials');
  const nameEl = document.getElementById('user-name-label');
  const roleEl = document.getElementById('user-role-label');
  if (initialsEl) initialsEl.textContent = initials;
  if (nameEl) nameEl.textContent = auth.user.full_name;
  if (roleEl) roleEl.textContent = roleMeta.shortTitle;

  const mobileBtn = document.getElementById('mobile-nav-btn');
  const navBox = document.getElementById('primary-pill-nav');
  mobileBtn?.addEventListener('click', () => {
    const open = navBox?.classList.toggle('open');
    mobileBtn.setAttribute('aria-expanded', String(Boolean(open)));
  });

  document.getElementById('signout-btn')?.addEventListener('click', async () => {
    await signOutAll();
    window.location.href = './login.html';
  });

  const runRender = async () => {
    await render();
    initSortableTables(document);
  };
  setViewRenderer(runRender);

  const mergedActions = { 'close-modal': () => closeModal(), ...actions };
  document.addEventListener('click', async (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const handler = mergedActions[actionEl.dataset.action];
    if (handler) await handler(actionEl);
  });

  try {
    await loadAllData();
    await runRender();
  } catch (err) {
    const container = getViewContainer();
    if (container) {
      container.innerHTML = `<div class="status-banner error">Could not load workspace: ${esc(err.message)}</div>`;
    }
    toast(err.message, 'error');
  }
}
