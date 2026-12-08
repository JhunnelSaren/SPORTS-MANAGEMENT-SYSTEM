/**
 * Shared reactive application state, active Event selector & live Postgres loader.
 */

import { hasAnyRole } from './auth.js';

export const state = {
  auth: null,
  api: null,
  activeEventId: '',
  tournaments: [],
  sports: [],
  teams: [],
  athletes: [],
  venues: [],
  matches: [],
  registrations: [],
  attendance: [],
  playerStats: [],
  statLeaderboard: [],
  equipment: [],
  equipmentLogs: [],
  announcements: [],
  auditLogs: [],
  draftScheduleStack: [],
  filters: {
    eventsSub: 'events',
    eventsSearch: '',
    sportsSearch: '',
    sportCategory: 'all',
    regStatus: '',
    matchesSub: 'schedule',
    matchSportId: '',
    matchStatus: '',
    scoringSportId: '',
    bracketSportId: '',
    rostersSub: 'teams',
    teamsSearch: '',
    teamsSportId: '',
    athletesSearch: '',
    athletesSportId: '',
    rosterMode: 'attendance', // 'attendance' | 'boxscore' | 'leaders'
    attMatchId: '',
    statsMatchId: '',
    statsSportId: '',
    opsSub: 'standings',
    standingsSportId: '',
    standingsDivision: '',
    auditSearch: '',
    auditEntity: '',
  },
};

let viewRenderer = async () => {};

export function setViewRenderer(fn) {
  viewRenderer = fn;
}

export async function refreshCurrentView() {
  await viewRenderer();
}

export function getActiveEvent() {
  return state.tournaments.find((t) => t.id === state.activeEventId) || state.tournaments[0] || null;
}

export function getEventSports(eventObj = null) {
  const ev = eventObj || getActiveEvent();
  if (!ev) return state.sports;
  const ids = ev.included_sport_ids || [];
  if (!ids.length) return state.sports;
  return state.sports.filter((s) => ids.includes(s.id));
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

  try {
    const savedEv = localStorage.getItem('sp_active_event_id') || '';
    if (savedEv && state.tournaments.some((t) => t.id === savedEv)) {
      state.activeEventId = savedEv;
    } else if (state.tournaments.length) {
      state.activeEventId = (state.tournaments.find((t) => t.status === 'active') || state.tournaments[0]).id;
    } else {
      state.activeEventId = '';
    }
  } catch {
    state.activeEventId = state.tournaments[0]?.id || '';
  }

  if (!state.filters.standingsSportId) {
    const evSports = getEventSports();
    if (evSports.length) state.filters.standingsSportId = evSports[0].id;
  }

  const [regs, att, stats, lb, eqLogs, logs] = await Promise.allSettled([
    state.api.getRegistrations(),
    state.api.getAttendance(),
    state.api.getStatistics(),
    state.api.getStatisticsLeaderboard(),
    state.api.getEquipmentLogs(),
    state.api.getAuditLogs(),
  ]);

  state.registrations = regs.status === 'fulfilled' ? (regs.value || []) : [];
  state.attendance = att.status === 'fulfilled' ? (att.value || []) : [];
  state.playerStats = stats.status === 'fulfilled' ? (stats.value || []) : [];
  state.statLeaderboard = lb.status === 'fulfilled' ? (lb.value || []) : [];
  state.equipmentLogs = eqLogs.status === 'fulfilled' ? (eqLogs.value || []) : [];
  state.auditLogs = logs.status === 'fulfilled' ? (logs.value || []) : [];
}
