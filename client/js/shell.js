/**
 * Minimal Top Pill Navigation Shell with Role-Based Module Distribution & Working Notification Center.
 */

import { ROLE_META } from './config.js';
import {
  getActiveAuthContext,
  initColorSchemeController,
  initModalDismissFallback,
  signOutAll,
} from './auth.js';
import { createApiClient } from './api.js';
import {
  can,
  getReadNoticeIds,
  getSport,
  getUnreadNotices,
  loadAllData,
  markAllNoticesRead,
  markNoticeRead,
  setShellSyncCallback,
  setViewRenderer,
  state,
} from './state.js';
import { closeModal, esc, fmtDateTime, getViewContainer, initSortableTables, statusBadgeHtml, toast } from './ui.js';
import { openAnnouncementModal } from './modules/notices-modal.js';

const NAV_ICONS = {
  dashboard: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  events: '<path d="M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>',
  matches: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/>',
  rosters: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  operations: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
};

function navIcon(id) {
  return `<svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NAV_ICONS[id] || ''}</svg>`;
}

const ALL_NAV_ITEMS = [
  { id: 'dashboard', href: './dashboard.html', label: 'Dashboard', roles: ['admin', 'scorekeeper', 'athlete'] },
  { id: 'events', href: './events.html', label: 'Events', roles: ['admin', 'athlete'] },
  { id: 'matches', href: './matches.html', label: 'Matches', roles: ['admin', 'scorekeeper', 'athlete'] },
  { id: 'rosters', href: './rosters.html', label: 'Rosters', roles: ['admin', 'scorekeeper', 'athlete'] },
  { id: 'operations', href: './operations.html', label: 'Operations', roles: ['admin', 'scorekeeper', 'athlete'] },
];

const ROLE_AUDIENCE_LABEL = {
  all: 'All Roles',
  admin: 'Admin',
  scorekeeper: 'Scorekeeper',
  athlete: 'Athlete',
};

const BRAND_SVG = `
  <svg class="brand-svg" viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <polygon points="4,28 24,6 22,22" fill="#24b3d8"/>
    <polygon points="10,30 22,22 32,30" fill="#113b67"/>
  </svg>
`;

function renderTopbarHtml(activePage, userRole = 'athlete', brandName = 'SportPulse') {
  const navItems = ALL_NAV_ITEMS.filter((item) => item.roles.includes(userRole));
  const navLinks = navItems
    .map(
      (item) =>
        `<a class="nav-pill" href="${item.href}" ${item.id === activePage ? 'aria-current="page"' : ''}>${navIcon(item.id)}<span>${esc(item.label)}</span></a>`
    )
    .join('');

  const roleShield = (ROLE_META[userRole] || ROLE_META.athlete).shield;
  return `
    <div class="topbar-utility" role="status">
      <div class="utility-left">
        <span class="utility-dot" aria-hidden="true"></span>
        <strong id="utility-brand">${esc(brandName)}</strong>
        <span class="utility-sep" aria-hidden="true">|</span>
        <span class="utility-event">Active Event: <strong id="utility-event-name">No event selected</strong></span>
      </div>
      <div class="utility-right">
        <span class="utility-status"><span class="status-dot" aria-hidden="true"></span>Operational</span>
        <time id="live-clock" class="tabular-nums" aria-label="Current time"></time>
        <span class="role-shield">${esc(roleShield)}</span>
      </div>
    </div>

    <a class="brand-lockup" href="./dashboard.html">
      ${BRAND_SVG}
      <span class="brand-text">
        <span id="shell-brand-name">${esc(brandName)}</span>
        <span class="brand-sub">Sports &amp; Tournament Operations</span>
      </span>
    </a>

    <button type="button" id="mobile-nav-btn" class="btn btn-secondary btn-sm mobile-nav-toggle" aria-expanded="false" aria-controls="primary-pill-nav">
      &#9776; Menu
    </button>

    <nav id="primary-pill-nav" class="top-nav-pills" aria-label="Primary Navigation">
      ${navLinks}
    </nav>

    <div class="topbar-right">
      <div class="notif-anchor">
        <button type="button" id="notif-bell-btn" class="icon-circle-btn" aria-expanded="false" aria-controls="notif-popover" title="Notifications &amp; Schedule Notices" aria-label="Open notifications">
          &#128276;
          <span id="notif-badge" class="notif-badge" hidden>0</span>
        </button>
        <section id="notif-popover" class="notif-popover" aria-label="Notifications" hidden>
          <div class="notif-pop-header">
            <div>
              <strong>Notifications</strong>
              <div id="notif-sub-label" class="hint">Role-targeted notices</div>
            </div>
            <div style="display:flex; gap:0.35rem; align-items:center;">
              <button type="button" id="notif-mark-all-btn" class="btn btn-ghost btn-sm">Mark all read</button>
            </div>
          </div>
          <div id="notif-pop-list" class="notif-pop-list"></div>
          <div class="notif-pop-footer">
            ${userRole === 'admin' ? '<button type="button" id="notif-announce-btn" class="btn btn-cerulean btn-sm">+ Announce Schedule</button>' : '<span></span>'}
            <a href="./operations.html#notices" class="btn btn-secondary btn-sm">View All Notices &rarr;</a>
          </div>
        </section>
      </div>
      ${userRole === 'admin' ? `<a href="./operations.html#users" id="settings-link" class="btn btn-secondary btn-sm settings-btn">${navIcon('operations')}<span>Settings</span></a>` : ''}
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

function updateUtilityEvent() {
  const utilEvent = document.getElementById('utility-event-name');
  if (!utilEvent) return;
  const activeEv = (state.tournaments || []).find((t) => t.id === state.activeEventId);
  utilEvent.textContent = activeEv ? activeEv.name : 'No event selected';
}

function syncNotificationCenter() {
  const brandEl = document.getElementById('shell-brand-name');
  if (brandEl && state.loginSettings?.brand_name) {
    brandEl.textContent = state.loginSettings.brand_name;
  }

  const utilBrand = document.getElementById('utility-brand');
  if (utilBrand && state.loginSettings?.brand_name) utilBrand.textContent = state.loginSettings.brand_name;
  updateUtilityEvent();

  const badgeEl = document.getElementById('notif-badge');
  const listEl = document.getElementById('notif-pop-list');
  const subEl = document.getElementById('notif-sub-label');
  const markAllBtn = document.getElementById('notif-mark-all-btn');
  if (!badgeEl || !listEl) return;

  const unread = getUnreadNotices();
  const readSet = getReadNoticeIds();
  const items = (state.announcements || []).slice(0, 12);

  badgeEl.hidden = unread.length === 0;
  badgeEl.textContent = unread.length > 9 ? '9+' : String(unread.length);
  if (markAllBtn) markAllBtn.hidden = unread.length === 0;
  if (subEl) {
    const roleName = state.auth?.user?.role || 'member';
    subEl.textContent = unread.length
      ? `${unread.length} unread for @${state.auth?.user?.username || roleName}`
      : `All caught up · ${roleName}`;
  }

  if (!items.length) {
    listEl.innerHTML = '<div class="muted small" style="padding:1.25rem; text-align:center;">No notifications or schedule announcements yet.</div>';
    return;
  }

  listEl.innerHTML = items
    .map((a) => {
      const isUnread = !readSet.has(String(a.id));
      const sp = a.sport_id ? getSport(a.sport_id) : null;
      const catTag = a.category === 'schedule' ? 'Schedule' : a.category === 'alert' ? 'Alert' : 'Notice';
      const roleTag = ROLE_AUDIENCE_LABEL[a.target_role] || 'All Roles';
      return `
        <article class="notif-item ${isUnread ? 'unread' : ''}" data-notif-id="${esc(a.id)}">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.5rem;">
            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
              ${isUnread ? '<span class="notif-dot" aria-label="Unread"></span>' : ''}
              <strong style="font-size:0.86rem;">${esc(a.title)}</strong>
            </div>
            ${statusBadgeHtml(a.priority || 'normal')}
          </div>
          <p class="small muted" style="margin:0.25rem 0 0.35rem;">${esc(a.body)}</p>
          <div style="display:flex; flex-wrap:wrap; gap:0.3rem; align-items:center; justify-content:space-between;">
            <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
              <span class="badge badge-cerulean">${esc(catTag)}</span>
              <span class="badge badge-navy">${esc(roleTag)}</span>
              ${sp ? `<span class="badge badge-mint">${esc(sp.name)}</span>` : ''}
            </div>
            <span class="hint">${esc(a.event_datetime ? fmtDateTime(a.event_datetime) : fmtDateTime(a.published_at))}</span>
          </div>
          ${a.venue_name ? `<div class="hint" style="margin-block-start:0.2rem;">Venue: ${esc(a.venue_name)}</div>` : ''}
        </article>
      `;
    })
    .join('');

  listEl.querySelectorAll('.notif-item[data-notif-id]').forEach((card) => {
    card.addEventListener('click', () => {
      markNoticeRead(card.dataset.notifId);
    });
  });
}

export async function initModulePage({ activePage, render, actions = {} }) {
  const auth = await getActiveAuthContext();
  if (!auth.isAuthenticated) {
    window.location.replace('./login.html');
    return;
  }

  state.auth = auth;
  state.api = createApiClient(auth);

  const topbarEl = document.getElementById('app-topbar');
  if (topbarEl) topbarEl.innerHTML = renderTopbarHtml(activePage, auth.user.role);

  initColorSchemeController('#theme-toggle-btn');

  const clockEl = document.getElementById('live-clock');
  if (clockEl) {
    const tick = () => {
      clockEl.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    };
    tick();
    setInterval(tick, 1000);
  }
  initModalDismissFallback();
  document.getElementById('dynamic-modal-close')?.addEventListener('click', closeModal);

  const roleMeta = ROLE_META[auth.user.role] || ROLE_META.athlete;
  const initials = (auth.user.full_name || auth.user.username || 'U')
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
  if (roleEl) roleEl.textContent = `@${auth.user.username} · ${roleMeta.shortTitle}`;

  const mobileBtn = document.getElementById('mobile-nav-btn');
  const navBox = document.getElementById('primary-pill-nav');
  mobileBtn?.addEventListener('click', () => {
    const open = navBox?.classList.toggle('open');
    mobileBtn.setAttribute('aria-expanded', String(Boolean(open)));
  });

  // Working Notification Bell Popover
  const bellBtn = document.getElementById('notif-bell-btn');
  const popEl = document.getElementById('notif-popover');
  const closePopover = () => {
    if (!popEl || popEl.hidden) return;
    popEl.hidden = true;
    bellBtn?.setAttribute('aria-expanded', 'false');
  };
  bellBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = popEl.hidden;
    popEl.hidden = !opening;
    bellBtn.setAttribute('aria-expanded', String(opening));
    if (opening) syncNotificationCenter();
  });
  document.addEventListener('click', (e) => {
    if (popEl && !popEl.hidden && !popEl.contains(e.target) && !bellBtn?.contains(e.target)) {
      closePopover();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePopover();
  });
  document.getElementById('notif-mark-all-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    markAllNoticesRead();
    toast('All notifications marked as read.', 'info');
  });
  document.getElementById('notif-announce-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closePopover();
    if (can('admin')) openAnnouncementModal(null, 'schedule');
  });

  document.getElementById('signout-btn')?.addEventListener('click', async () => {
    await signOutAll();
    window.location.href = './login.html';
  });

  setShellSyncCallback(syncNotificationCenter);
  document.addEventListener('change', () => setTimeout(updateUtilityEvent, 0));
  document.addEventListener('click', () => setTimeout(updateUtilityEvent, 0));

  const activeNavDef = ALL_NAV_ITEMS.find((item) => item.id === activePage);
  if (activeNavDef && !activeNavDef.roles.includes(auth.user.role)) {
    const container = getViewContainer();
    if (container) {
      container.innerHTML = `
        <div class="card" style="text-align:center; padding:2.5rem 1.5rem; max-inline-size:620px; margin:1.5rem auto;">
          <h1 style="margin-block-end:0.45rem;">Module Restricted for Your Role</h1>
          <p class="muted">The <strong>${esc(activeNavDef.label)}</strong> workspace is not assigned to the <strong>${esc(roleMeta.shortTitle)}</strong> role.</p>
          <div class="toolbar" style="justify-content:center; margin-block-start:1rem;">
            <a href="./dashboard.html" class="btn btn-primary btn-sm">Back to Dashboard</a>
            ${auth.user.role === 'scorekeeper' ? '<a href="./matches.html" class="btn btn-secondary btn-sm">Open Matches &amp; Scoring</a>' : ''}
          </div>
        </div>
      `;
    }
    return;
  }

  const runRender = async () => {
    await render();
    initSortableTables(document);
  };
  setViewRenderer(runRender);

  const mergedActions = {
    'close-modal': () => closeModal(),
    'quick-announce-schedule': () => {
      if (can('admin')) openAnnouncementModal(null, 'schedule');
    },
    ...actions,
  };
  document.addEventListener('click', async (e) => {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const handler = mergedActions[actionEl.dataset.action];
    if (!handler || actionEl.dataset.busy === '1') return;
    actionEl.dataset.busy = '1';
    try {
      await handler(actionEl);
    } finally {
      if (actionEl.isConnected) delete actionEl.dataset.busy;
    }
  });

  const bootWorkspace = async () => {
    const container = getViewContainer();
    if (container) {
      container.setAttribute('aria-busy', 'true');
      container.innerHTML = `
        <div class="loading-shell" role="status" aria-live="polite">
          <div class="loading-spinner" aria-hidden="true"></div>
          <div>
            <strong>Loading Sports Workspace...</strong>
            <div class="hint">Syncing events, teams, schedules, and notifications from Supabase.</div>
          </div>
        </div>
      `;
    }
    try {
      await loadAllData();
      if (container) container.removeAttribute('aria-busy');
      await runRender();
    } catch (err) {
      if (container) {
        container.removeAttribute('aria-busy');
        container.innerHTML = `
          <div class="status-banner error" role="alert" style="display:flex; justify-content:space-between; align-items:center; gap:0.85rem; flex-wrap:wrap;">
            <div>
              <strong>Could not load workspace data</strong>
              <div class="small">${esc(err.message || 'Check that FastAPI and Supabase are reachable.')}</div>
            </div>
            <button type="button" id="retry-workspace-btn" class="btn btn-primary btn-sm">Retry Connection</button>
          </div>
        `;
        document.getElementById('retry-workspace-btn')?.addEventListener('click', bootWorkspace);
      }
      toast(err.message || 'Failed to load workspace.', 'error');
    }
  };

  await bootWorkspace();
}
