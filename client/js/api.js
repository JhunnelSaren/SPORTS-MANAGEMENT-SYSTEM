/**
 * Live API Client connecting frontend directly to Python FastAPI + Supabase PostgreSQL & Storage.
 */

import { getAppConfig } from './config.js';
import { getSupabaseClient } from './auth.js';

async function fastApiRequest(path, { method = 'GET', body = null, token = null } = {}) {
  const { API_BASE_URL } = getAppConfig();
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }

  if (!res.ok) {
    const detail = data?.detail;
    const msg =
      typeof detail === 'string'
        ? detail
        : detail?.message || JSON.stringify(detail) || `API Error (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    err.detail = detail;
    throw err;
  }
  return data;
}

export function createApiClient(authContext) {
  const token = authContext?.accessToken || null;

  return {
    checkHealth() {
      return fastApiRequest('/api/health');
    },

    // Events / Tournaments + Included Sports
    getTournaments() {
      return fastApiRequest('/api/tournaments', { token });
    },
    createTournament(payload) {
      return fastApiRequest('/api/tournaments', { method: 'POST', body: payload, token });
    },
    updateTournament(id, payload) {
      return fastApiRequest(`/api/tournaments/${id}`, { method: 'PATCH', body: payload, token });
    },
    deleteTournament(id) {
      return fastApiRequest(`/api/tournaments/${id}`, { method: 'DELETE', token });
    },

    // Master Sports Catalog
    getSports() {
      return fastApiRequest('/api/sports', { token });
    },
    createSport(payload) {
      return fastApiRequest('/api/sports', { method: 'POST', body: payload, token });
    },
    updateSport(id, payload) {
      return fastApiRequest(`/api/sports/${id}`, { method: 'PATCH', body: payload, token });
    },

    // Team Registrations
    getRegistrations() {
      return fastApiRequest('/api/registrations', { token });
    },
    createRegistration(payload) {
      return fastApiRequest('/api/registrations', { method: 'POST', body: payload, token });
    },
    reviewRegistration(id, payload) {
      return fastApiRequest(`/api/registrations/${id}`, { method: 'PATCH', body: payload, token });
    },
    deleteRegistration(id) {
      return fastApiRequest(`/api/registrations/${id}`, { method: 'DELETE', token });
    },

    // Athletes & Medical Clearance
    getAthletes() {
      return fastApiRequest('/api/athletes', { token });
    },
    createAthlete(payload) {
      return fastApiRequest('/api/athletes', { method: 'POST', body: payload, token });
    },
    updateAthlete(id, payload) {
      return fastApiRequest(`/api/athletes/${id}`, { method: 'PATCH', body: payload, token });
    },
    deleteAthlete(id) {
      return fastApiRequest(`/api/athletes/${id}`, { method: 'DELETE', token });
    },
    getAthleteHistory(id) {
      return fastApiRequest(`/api/athletes/${id}/history`, { token });
    },

    // Teams & Rosters
    getTeams() {
      return fastApiRequest('/api/teams', { token });
    },
    createTeam(payload) {
      return fastApiRequest('/api/teams', { method: 'POST', body: payload, token });
    },
    updateTeam(id, payload) {
      return fastApiRequest(`/api/teams/${id}`, { method: 'PATCH', body: payload, token });
    },
    deleteTeam(id) {
      return fastApiRequest(`/api/teams/${id}`, { method: 'DELETE', token });
    },
    getTeamRoster(teamId) {
      return fastApiRequest(`/api/teams/${teamId}/roster`, { token });
    },
    addRosterMember(teamId, payload) {
      return fastApiRequest(`/api/teams/${teamId}/roster`, { method: 'POST', body: payload, token });
    },
    removeRosterMember(teamId, athleteId) {
      return fastApiRequest(`/api/teams/${teamId}/roster/${athleteId}`, { method: 'DELETE', token });
    },

    // Venues
    getVenues() {
      return fastApiRequest('/api/venues', { token });
    },
    createVenue(payload) {
      return fastApiRequest('/api/venues', { method: 'POST', body: payload, token });
    },
    updateVenue(id, payload) {
      return fastApiRequest(`/api/venues/${id}`, { method: 'PATCH', body: payload, token });
    },

    // Scheduling & Generators
    getMatches() {
      return fastApiRequest('/api/matches', { token });
    },
    checkConflicts(payload) {
      return fastApiRequest('/api/matches/check-conflicts', { method: 'POST', body: payload, token });
    },
    createMatch(payload) {
      return fastApiRequest('/api/matches', { method: 'POST', body: payload, token });
    },
    createMatchBatch(matches) {
      return fastApiRequest('/api/matches/batch', { method: 'POST', body: { matches }, token });
    },
    updateMatch(matchId, payload) {
      return fastApiRequest(`/api/matches/${matchId}`, { method: 'PATCH', body: payload, token });
    },
    deleteMatch(matchId) {
      return fastApiRequest(`/api/matches/${matchId}`, { method: 'DELETE', token });
    },
    generateRoundRobin(payload) {
      return fastApiRequest('/api/matches/generate/round-robin', { method: 'POST', body: payload, token });
    },
    generateElimination(payload) {
      return fastApiRequest('/api/matches/generate/single-elimination', { method: 'POST', body: payload, token });
    },
    generateHeats(payload) {
      return fastApiRequest('/api/matches/generate/heats', { method: 'POST', body: payload, token });
    },

    // Scoring & Standings
    submitScore(matchId, { finalize, payload, correction_reason = null }) {
      return fastApiRequest(`/api/matches/${matchId}/score`, {
        method: 'POST',
        body: { finalize, correction_reason, payload },
        token,
      });
    },
    getStandings(sportId, division = '', tournamentId = '') {
      const qs = new URLSearchParams();
      if (division) qs.set('division', division);
      if (tournamentId) qs.set('tournament_id', tournamentId);
      const q = qs.toString() ? `?${qs.toString()}` : '';
      return fastApiRequest(`/api/standings/${sportId}${q}`, { token });
    },

    // Attendance & Box Score Statistics
    getAttendance(gameId = '') {
      const qs = gameId ? `?game_id=${encodeURIComponent(gameId)}` : '';
      return fastApiRequest(`/api/attendance${qs}`, { token });
    },
    saveGameAttendance(gameId, entries) {
      return fastApiRequest(`/api/attendance/game/${gameId}`, { method: 'PUT', body: { entries }, token });
    },
    getStatistics(gameId = '') {
      const qs = gameId ? `?game_id=${encodeURIComponent(gameId)}` : '';
      return fastApiRequest(`/api/statistics${qs}`, { token });
    },
    getStatisticsLeaderboard(sportId = '') {
      const qs = sportId ? `?sport_id=${encodeURIComponent(sportId)}` : '';
      return fastApiRequest(`/api/statistics/leaderboard${qs}`, { token });
    },
    saveGameStatistics(gameId, entries) {
      return fastApiRequest(`/api/statistics/game/${gameId}`, { method: 'PUT', body: { entries }, token });
    },

    // Equipment, Announcements & Audit Logs
    getEquipment() {
      return fastApiRequest('/api/equipment', { token });
    },
    createEquipment(payload) {
      return fastApiRequest('/api/equipment', { method: 'POST', body: payload, token });
    },
    checkoutEquipment(id, payload) {
      return fastApiRequest(`/api/equipment/${id}/checkout`, { method: 'POST', body: payload, token });
    },
    checkinEquipment(id, payload) {
      return fastApiRequest(`/api/equipment/${id}/checkin`, { method: 'POST', body: payload, token });
    },
    getEquipmentLogs() {
      return fastApiRequest('/api/equipment/logs', { token });
    },
    getAnnouncements() {
      return fastApiRequest('/api/announcements', { token });
    },
    createAnnouncement(payload) {
      return fastApiRequest('/api/announcements', { method: 'POST', body: payload, token });
    },
    deleteAnnouncement(id) {
      return fastApiRequest(`/api/announcements/${id}`, { method: 'DELETE', token });
    },
    getAuditLogs() {
      return fastApiRequest('/api/audit-logs', { token });
    },
    getSortedScheduleQueue(sportId = '') {
      const qs = sportId ? `?sport_id=${encodeURIComponent(sportId)}` : '';
      return fastApiRequest(`/api/schedule/sorted-queue${qs}`, { token });
    },

    // Supabase Storage & CSV Exports
    async uploadMedia(file, folder = 'athletes') {
      const supabase = getSupabaseClient();
      if (!supabase) throw new Error('Supabase Storage requires valid Supabase keys.');
      const { STORAGE_BUCKET } = getAppConfig();
      const safeExt = (file.name.split('.').pop() || 'png').replace(/[^a-zA-Z0-9]/g, '');
      const path = `${folder}/${Date.now()}-${Math.random().toString(16).slice(2)}.${safeExt}`;
      const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(path, file, { upsert: true });
      if (error) throw error;
      const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path);
      return data.publicUrl;
    },

    async downloadCsv(reportType, queryParams = {}) {
      const { API_BASE_URL } = getAppConfig();
      const qs = new URLSearchParams();
      Object.entries(queryParams).forEach(([k, v]) => {
        if (v) qs.set(k, v);
      });
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const headers = {};
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/api/reports/${reportType}.csv${suffix}`, { headers });
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || `Failed to export ${reportType} CSV.`);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = /filename="?([^"]+)"?/i.exec(disposition);
      const filename = match ? match[1] : `${reportType}.csv`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}
