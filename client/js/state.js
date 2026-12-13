/**
 * Shared reactive application state, active Event selector & live Postgres loader.
 */

import { hasAnyRole } from './auth.js';

export const state = {
  auth: null,
  api: null,
  activeEventId: '',
  loginSettings: null,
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
  users: [],
  draftScheduleStack: [],
  filters: {
    eventsSub: 'events',
    eventsSearch: '',
    sportsSearch: '',
    sportCategory: 'all',
    regStatus: '',
    matchesSub: 'schedule',
    matchSearch: '',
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
    noticeCategory: '',
    noticeRole: '',
    auditSearch: '',
    auditEntity: '',
    auditRole: '',
    usersSearch: '',
    usersRole: '',
  },
};

let viewRenderer = async () => {};
let shellSyncCallback = () => {};

export function setViewRenderer(fn) {
  viewRenderer = fn;
}

export function setShellSyncCallback(fn) {
  shellSyncCallback = fn;
}

export async function refreshCurrentView() {
  shellSyncCallback();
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

export function getReadNoticeIds() {
  const uid = state.auth?.user?.id || 'anon';
  try {
    const raw = localStorage.getItem(`sp_read_notices_${uid}`);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

export function markNoticeRead(noticeId) {
  const uid = state.auth?.user?.id || 'anon';
  const ids = getReadNoticeIds();
  ids.add(String(noticeId));
  try {
    localStorage.setItem(`sp_read_notices_${uid}`, JSON.stringify([...ids]));
  } catch {}
  shellSyncCallback();
}

export function markAllNoticesRead() {
  const uid = state.auth?.user?.id || 'anon';
  const ids = getReadNoticeIds();
  (state.announcements || []).forEach((a) => ids.add(String(a.id)));
  try {
    localStorage.setItem(`sp_read_notices_${uid}`, JSON.stringify([...ids]));
  } catch {}
  shellSyncCallback();
}

export function getUnreadNotices() {
  const readSet = getReadNoticeIds();
  return (state.announcements || []).filter((a) => !readSet.has(String(a.id)));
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

  const evSports = getEventSports();
  if (!state.filters.standingsSportId || !evSports.some((s) => s.id === state.filters.standingsSportId)) {
    state.filters.standingsSportId = evSports[0]?.id || '';
  }
  if (!state.filters.bracketSportId || !evSports.some((s) => s.id === state.filters.bracketSportId)) {
    state.filters.bracketSportId = evSports[0]?.id || '';
  }

  const isAdmin = can('admin');
  const [regs, att, stats, lb, eqLogs, loginCfg, logs, users] = await Promise.allSettled([
    state.api.getRegistrations(),
    state.api.getAttendance(),
    state.api.getStatistics(),
    state.api.getStatisticsLeaderboard(),
    state.api.getEquipmentLogs(),
    state.api.getLoginSettings(),
    isAdmin ? state.api.getAuditLogs() : Promise.resolve([]),
    isAdmin ? state.api.getUsers() : Promise.resolve([]),
  ]);

  state.registrations = regs.status === 'fulfilled' ? (regs.value || []) : [];
  state.attendance = att.status === 'fulfilled' ? (att.value || []) : [];
  state.playerStats = stats.status === 'fulfilled' ? (stats.value || []) : [];
  state.statLeaderboard = lb.status === 'fulfilled' ? (lb.value || []) : [];
  state.equipmentLogs = eqLogs.status === 'fulfilled' ? (eqLogs.value || []) : [];
  state.loginSettings = loginCfg.status === 'fulfilled' ? loginCfg.value : null;
  state.auditLogs = logs.status === 'fulfilled' ? (logs.value || []) : [];
  state.users = users.status === 'fulfilled' ? (users.value || []) : [];

  shellSyncCallback();
}
