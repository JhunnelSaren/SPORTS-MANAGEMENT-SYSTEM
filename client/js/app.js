/**
 * Sports Management System - Modular SPA Application Shell & Router
 * Connects auth, API access, shared state, and all 11 feature modules.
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
import { getAthlete, loadAllData, setViewRenderer, state } from './state.js';
import { closeModal, esc, getViewContainer, toast } from './ui.js';

import { renderDashboardView } from './modules/dashboard.js';
import { openAddSportModal, renderSportsGrid, renderSportsView } from './modules/sports.js';
import { openCreateTeamModal, openRosterModal, renderTeamsView } from './modules/teams.js';
import {
  deleteAthleteRecord,
  openAthleteModal,
  renderAthletesView,
  toggleAthleteMedical,
} from './modules/athletes.js';
import { openAddVenueModal, renderVenuesView, toggleVenueStatus } from './modules/venues.js';
import {
  openAutoGenerateModal,
  openScheduleMatchModal,
  renderScheduleView,
} from './modules/schedule.js';
import { openDynamicScoreModal, renderScoringView } from './modules/scoring.js';
import { renderStandingsView } from './modules/standings.js';
import {
  openAddEquipmentModal,
  openEquipmentActionModal,
  renderEquipmentView,
} from './modules/equipment.js';
import {
  deleteAnnouncementRecord,
  openAddAnnouncementModal,
  renderAnnouncementsView,
} from './modules/announcements.js';
import { renderReportsView } from './modules/reports.js';

const VIEW_RENDERERS = {
  dashboard: renderDashboardView,
  sports: renderSportsView,
  teams: renderTeamsView,
  athletes: renderAthletesView,
  venues: renderVenuesView,
  schedule: renderScheduleView,
  scoring: renderScoringView,
  standings: renderStandingsView,
  equipment: renderEquipmentView,
  announcements: renderAnnouncementsView,
  reports: renderReportsView,
};

async function renderCurrentView() {
  const fn = VIEW_RENDERERS[state.currentView] || renderDashboardView;
  await fn();
}

setViewRenderer(renderCurrentView);

async function navigateTo(view) {
  state.currentView = view;
  document.querySelectorAll('.nav-item-btn').forEach((btn) => {
    btn.setAttribute('aria-current', btn.dataset.view === view ? 'page' : 'false');
  });

  document.getElementById('app-sidebar')?.classList.remove('open');
  const backdrop = document.getElementById('sidebar-backdrop');
  if (backdrop) {
    backdrop.classList.remove('open');
    backdrop.hidden = true;
  }
  document.getElementById('mobile-menu-btn')?.setAttribute('aria-expanded', 'false');

  await renderCurrentView();
}

const ACTION_HANDLERS = {
  'close-modal': () => closeModal(),
  'open-add-sport': () => openAddSportModal(),
  'open-add-team': () => openCreateTeamModal(),
  'open-roster-modal': (el) => openRosterModal(el.dataset.teamId),
  'open-add-athlete': () => openAthleteModal(null),
  'open-edit-athlete': (el) => openAthleteModal(getAthlete(el.dataset.athleteId)),
  'open-add-venue': () => openAddVenueModal(),
  'open-schedule-match': () => openScheduleMatchModal(),
  'open-generate-modal': () => openAutoGenerateModal(),
  'open-score-modal': (el) => openDynamicScoreModal(el.dataset.matchId),
  'open-add-equipment': () => openAddEquipmentModal(),
  'eq-checkout': (el) => openEquipmentActionModal(el.dataset.eqId, 'checkout'),
  'eq-checkin': (el) => openEquipmentActionModal(el.dataset.eqId, 'checkin'),
  'open-add-ann': () => openAddAnnouncementModal(),
  'toggle-medical': (el) => toggleAthleteMedical(el.dataset.athleteId),
  'delete-athlete': (el) => deleteAthleteRecord(el.dataset.athleteId),
  'toggle-venue-status': (el) => toggleVenueStatus(el.dataset.venueId),
  'delete-ann': (el) => deleteAnnouncementRecord(el.dataset.annId),
  'export-standings-csv': () =>
    state.api
      .downloadCsv('standings', {
        sport_id: state.filters.standingsSportId,
        division: state.filters.standingsDivision,
      })
      .catch((err) => toast(err.message, 'error')),
  'export-athletes-csv': () =>
    state.api
      .downloadCsv('athletes', { sport_id: state.filters.athletesSportId })
      .catch((err) => toast(err.message, 'error')),
};

document.addEventListener('click', async (e) => {
  const navBtn = e.target.closest('.nav-item-btn[data-view]');
  if (navBtn) {
    await navigateTo(navBtn.dataset.view);
    return;
  }

  const gotoBtn = e.target.closest('[data-goto]');
  if (gotoBtn) {
    await navigateTo(gotoBtn.dataset.goto);
    return;
  }

  const catBtn = e.target.closest('[data-sport-cat]');
  if (catBtn) {
    state.filters.sportCategory = catBtn.dataset.sportCat;
    renderSportsGrid();
    return;
  }

  const schedModeBtn = e.target.closest('[data-sched-mode]');
  if (schedModeBtn) {
    state.filters.scheduleDisplay = schedModeBtn.dataset.schedMode;
    renderScheduleView();
    return;
  }

  const actionEl = e.target.closest('[data-action]');
  if (!actionEl) return;

  const handler = ACTION_HANDLERS[actionEl.dataset.action];
  if (handler) {
    await handler(actionEl);
  }
});

async function bootstrap() {
  initColorSchemeController();
  initModalDismissFallback();
  document.getElementById('dynamic-modal-close')?.addEventListener('click', closeModal);

  const auth = await getActiveAuthContext();
  if (!auth.isAuthenticated) {
    window.location.href = './index.html';
    return;
  }

  state.auth = auth;
  state.api = createApiClient(auth);

  const roleMeta = ROLE_META[auth.user.role] || ROLE_META.athlete;
  document.getElementById('user-name-label').textContent = auth.user.full_name;
  const badge = document.getElementById('user-role-badge');
  badge.textContent = roleMeta.label;
  badge.className = `badge ${roleMeta.badgeClass}`;

  if (auth.isDemo) {
    document.getElementById('demo-banner').hidden = false;
    const roleBox = document.getElementById('demo-role-switcher-box');
    const roleSelect = document.getElementById('quick-demo-role');
    roleBox.hidden = false;
    roleSelect.value = auth.user.role;
    roleSelect.addEventListener('change', (e) => {
      enterDemoSession(e.target.value);
      window.location.reload();
    });
    document.getElementById('reset-demo-btn').addEventListener('click', async () => {
      resetDemoStore();
      toast('Demo data reset to clean seed state.', 'info');
      await loadAllData();
      await renderCurrentView();
    });
  }

  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const menuBtn = document.getElementById('mobile-menu-btn');
  const closeDrawer = () => {
    sidebar.classList.remove('open');
    backdrop.classList.remove('open');
    backdrop.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
  };
  menuBtn.addEventListener('click', () => {
    const opening = !sidebar.classList.contains('open');
    sidebar.classList.toggle('open', opening);
    backdrop.classList.toggle('open', opening);
    backdrop.hidden = !opening;
    menuBtn.setAttribute('aria-expanded', String(opening));
  });
  backdrop.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && sidebar.classList.contains('open')) closeDrawer();
  });

  document.getElementById('signout-btn').addEventListener('click', async () => {
    await signOutAll();
    window.location.href = './index.html';
  });

  try {
    await loadAllData();
    await renderCurrentView();
  } catch (err) {
    getViewContainer().innerHTML = `<div class="status-banner error">Failed to load backend data: ${esc(err.message)}</div>`;
    toast(err.message, 'error');
  }
}

bootstrap();
