/**
 * Shared reactive application state, lookup selectors, RBAC guard, and data loader.
 */

import { hasAnyRole } from './auth.js';

export const state = {
  auth: null,
  api: null,
  currentView: 'dashboard',
  tournaments: [],
  sports: [],
  teams: [],
  athletes: [],
  venues: [],
  matches: [],
  equipment: [],
  equipmentLogs: [],
  announcements: [],
  coaches: [],
  tabulation: null,
  filters: {
    sportCategory: 'all',
    sportsSearch: '',
    tabulationTier: 'all',
    tabulationSearch: '',
    teamsSportId: '',
    teamsSearch: '',
    athletesSportId: '',
    athletesSearch: '',
    scheduleSportId: '',
    scheduleStatus: '',
    scheduleDisplay: 'list', // 'list' | 'bracket' | 'heats'
    scoringSportId: '',
    standingsSportId: '',
    standingsDivision: '',
  },
};

let viewRenderer = async () => {};

export function setViewRenderer(fn) {
  viewRenderer = fn;
}

export async function refreshCurrentView() {
  await viewRenderer();
}

export function getSport(id) {
  return state.sports.find((s) => s.id === id) || null;
}

export function getTeam(id) {
  return state.teams.find((t) => t.id === id) || null;
}

export function getAthlete(id) {
  return state.athletes.find((a) => a.id === id) || null;
}

export function getVenue(id) {
  return state.venues.find((v) => v.id === id) || null;
}

export function can(...roles) {
  return hasAnyRole(state.auth?.user?.role, roles);
}

export async function loadAllData() {
  const [tournaments, sports, teams, athletes, venues, matches, equipment, announcements] =
    await Promise.all([
      state.api.getTournaments(),
      state.api.getSports(),
      state.api.getTeams(),
      state.api.getAthletes(),
      state.api.getVenues(),
      state.api.getMatches(),
      state.api.getEquipment(),
      state.api.getAnnouncements(),
    ]);

  state.tournaments = tournaments || [];
  state.sports = sports || [];
  state.teams = teams || [];
  state.athletes = athletes || [];
  state.venues = venues || [];
  state.matches = matches || [];
  state.equipment = equipment || [];
  state.announcements = announcements || [];

  if (!state.filters.standingsSportId && state.sports.length) {
    state.filters.standingsSportId = state.sports[0].id;
  }

  try {
    state.tabulation = await state.api.getTabulation();
  } catch {
    state.tabulation = null;
  }

  try {
    state.coaches = await state.api.getProfiles('coach');
  } catch {
    state.coaches = [];
  }

  try {
    state.equipmentLogs = await state.api.getEquipmentLogs();
  } catch {
    state.equipmentLogs = [];
  }

  const activeTournament = state.tournaments.find((t) => t.status === 'active') || state.tournaments[0];
  const topbarEl = document.getElementById('topbar-tournament');
  if (activeTournament && topbarEl) {
    topbarEl.textContent = activeTournament.name;
  }
}
