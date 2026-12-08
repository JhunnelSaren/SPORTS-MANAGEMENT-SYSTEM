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
        `<a class="nav-pill" href="${item.href}" ${item.id === activePage ? 'aria-current="page"' : ''}>${esc(item.label)}</a>`
    )
    .join('');

  return `
    <a class="brand-lockup" href="./dashboard.html">
      ${BRAND_SVG}
      <span id="shell-brand-name">${esc(brandName)}</span>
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

function syncNotificationCenter() {
  const brandEl = document.getElementById('shell-brand-name');
  if (brandEl && state.loginSettings?.brand_name) {
    brandEl.textContent = state.loginSettings.brand_name;
  }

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
