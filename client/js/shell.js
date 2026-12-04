/**
 * Shared Authenticated Page Shell for all standalone HTML modules.
 * Renders consistent sidebar links (<a href> with aria-current="page"),
 * handles Sign Out, Demo role switching, mobile menu, and action delegation.
 */

import { ROLE_META } from './config.js';
import {
  enterDemoSession,
  getActiveAuthContext,
  initColorSchemeController,
  initModalDismissFallback,
  signOutAll,
} from './auth.js';
import { createApiClient, resetDemoStore } from './api.js';
import { loadAllData, setViewRenderer, state } from './state.js';
import { closeModal, esc, getViewContainer, toast } from './ui.js';

const NAV_ITEMS = [
  { id: 'dashboard', href: './dashboard.html', icon: '&#127968;', label: 'Home Dashboard' },
  { id: 'tabulation', href: './tabulation.html', icon: '&#127942;', label: 'Palaro Points Sheet' },
  { id: 'scoring', href: './scoring.html', icon: '&#9889;', label: 'Enter Match Scores' },
  { id: 'schedule', href: './schedule.html', icon: '&#128197;', label: 'Game Schedule' },
  { id: 'standings', href: './standings.html', icon: '&#128202;', label: 'Sport Standings' },
  { id: 'teams', href: './teams.html', icon: '&#128101;', label: 'Teams & Houses' },
  { id: 'athletes', href: './athletes.html', icon: '&#127939;', label: 'Players & Medical' },
  { id: 'sports', href: './sports.html', icon: '&#127941;', label: 'Sports & Point Tiers' },
  { id: 'venues', href: './venues.html', icon: '&#127967;', label: 'Venues & Courts' },
  { id: 'equipment', href: './equipment.html', icon: '&#129520;', label: 'Equipment' },
  { id: 'announcements', href: './announcements.html', icon: '&#128227;', label: 'Announcements' },
  { id: 'reports', href: './reports.html', icon: '&#128196;', label: 'Download Reports' },
];

function renderShellChrome(activePage) {
  const sidebarEl = document.getElementById('app-sidebar');
  if (sidebarEl) {
    sidebarEl.innerHTML = `
      <div class="brand-mark">
        <span class="brand-icon" aria-hidden="true">&#127942;</span>
        <div>
          <div style="font-size: 0.95rem;">SPORTS PORTAL</div>
          <div class="hint">Simple Control Hub</div>
        </div>
      </div>

      <nav class="sidebar-nav" aria-label="System Modules">
        <ul>
          ${NAV_ITEMS.map((item) => `
            <li>
              <a
                href="${item.href}"
                class="nav-item-btn"
                ${item.id === activePage ? 'aria-current="page"' : ''}
              >
                <span aria-hidden="true">${item.icon}</span>
                <span>${item.label}</span>
              </a>
            </li>
          `).join('')}
        </ul>
      </nav>

      <div style="margin-block-start: auto; padding-block-start: 0.75rem; border-block-start: 1px solid var(--border);">
        <div id="demo-role-switcher-box" hidden style="margin-block-end: 0.75rem;">
          <label for="quick-demo-role" class="hint" style="display: block; margin-block-end: 0.3rem;">Preview Different Role</label>
          <select id="quick-demo-role" aria-label="Switch demo role">
            <option value="admin">Organizer (Admin)</option>
            <option value="scorekeeper">Scorekeeper</option>
            <option value="coach">Coach</option>
            <option value="athlete">Athlete / Viewer</option>
          </select>
        </div>
        <button type="button" id="signout-btn" class="btn btn-secondary" style="inline-size: 100%;">
          Sign Out
        </button>
      </div>
    `;
  }

  const topbarEl = document.getElementById('app-topbar');
  if (topbarEl) {
    topbarEl.innerHTML = `
      <div class="topbar-left">
        <button
          type="button"
          id="mobile-menu-btn"
          class="btn btn-secondary btn-sm mobile-menu-btn"
          aria-expanded="false"
          aria-controls="app-sidebar"
        >
          Menu
        </button>
        <span id="topbar-tournament" class="badge badge-neutral">ACLC Palaro 2026 Sports Festival</span>
      </div>

      <div class="topbar-right">
        <div class="theme-switcher" role="group" aria-label="Color theme">
          <button type="button" data-theme-choice="system" aria-pressed="true">Auto</button>
          <button type="button" data-theme-choice="light" aria-pressed="false">Light</button>
          <button type="button" data-theme-choice="dark" aria-pressed="false">Dark</button>
        </div>
        <span id="user-name-label" class="small" style="font-weight: 600;">Loading...</span>
        <span id="user-role-badge" class="badge badge-neutral">User</span>
      </div>
    `;
  }
}

export async function initModulePage({ activePage, render, actions = {} }) {
  state.currentView = activePage;
  renderShellChrome(activePage);

  initColorSchemeController();
  initModalDismissFallback();
  document.getElementById('dynamic-modal-close')?.addEventListener('click', closeModal);

  const auth = await getActiveAuthContext();
  if (!auth.isAuthenticated) {
    window.location.replace('./login.html');
    return;
  }

  state.auth = auth;
  state.api = createApiClient(auth);
  setViewRenderer(render);

  const roleMeta = ROLE_META[auth.user.role] || ROLE_META.athlete;
  document.getElementById('user-name-label').textContent = auth.user.full_name;
  const badge = document.getElementById('user-role-badge');
  badge.textContent = roleMeta.label;
  badge.className = `badge ${roleMeta.badgeClass}`;

  if (auth.isDemo) {
    const demoBanner = document.getElementById('demo-banner');
    if (demoBanner) demoBanner.hidden = false;
    const roleBox = document.getElementById('demo-role-switcher-box');
    const roleSelect = document.getElementById('quick-demo-role');
    if (roleBox && roleSelect) {
      roleBox.hidden = false;
      roleSelect.value = auth.user.role;
      roleSelect.addEventListener('change', (e) => {
        enterDemoSession(e.target.value);
        window.location.reload();
      });
    }
    document.getElementById('reset-demo-btn')?.addEventListener('click', async () => {
      resetDemoStore();
      toast('Demo data reset cleanly.', 'info');
      await loadAllData();
      await render();
    });
  }

  // Mobile sidebar drawer
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const menuBtn = document.getElementById('mobile-menu-btn');
  const closeDrawer = () => {
    sidebar?.classList.remove('open');
    backdrop?.classList.remove('open');
    if (backdrop) backdrop.hidden = true;
    menuBtn?.setAttribute('aria-expanded', 'false');
  };
  menuBtn?.addEventListener('click', () => {
    const opening = !sidebar?.classList.contains('open');
    sidebar?.classList.toggle('open', opening);
    backdrop?.classList.toggle('open', opening);
    if (backdrop) backdrop.hidden = !opening;
    menuBtn?.setAttribute('aria-expanded', String(opening));
  });
  backdrop?.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar?.classList.contains('open')) closeDrawer();
  });

  document.getElementById('signout-btn')?.addEventListener('click', async () => {
    await signOutAll();
    window.location.href = './login.html';
  });

  // Action button delegation for the page module
  const mergedActions = {
    'close-modal': () => closeModal(),
    ...actions,
  };
  document.addEventListener('click', async (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const handler = mergedActions[actionEl.dataset.action];
    if (handler) {
      await handler(actionEl);
    }
  });

  try {
    await loadAllData();
    await render();
  } catch (err) {
    const container = getViewContainer();
    if (container) {
      container.innerHTML = `<div class="status-banner error">Could not load data: ${esc(err.message)}</div>`;
    }
    toast(err.message, 'error');
  }
}
