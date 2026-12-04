/**
 * Shared DOM helpers, XSS escaping, modal manager, toast notifications, and match formatting.
 */

import { can, getSport, getTeam, getVenue } from './state.js';

export function getViewContainer() {
  return document.getElementById('view-container');
}

export function getModalBodyEl() {
  return document.getElementById('dynamic-modal-body');
}

export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Keep dark-themed house badges (like Blackbulls #18181b) readable on dark backgrounds.
 */
export function houseSwatch(colorHex) {
  const c = String(colorHex || '#2563eb').trim();
  if (c.toLowerCase() === '#18181b') {
    return 'light-dark(#18181b, #cbd5e1)';
  }
  return esc(c);
}

export function fmtDateTime(iso) {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function toLocalInputValue(dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

export function statusBadgeHtml(status) {
  const s = String(status || '').toLowerCase();
  const map = {
    live: 'badge-live',
    completed: 'badge-success',
    scheduled: 'badge-brand',
    active: 'badge-success',
    available: 'badge-success',
    pending: 'badge-warning',
    checked_out: 'badge-warning',
    maintenance: 'badge-danger',
    postponed: 'badge-warning',
    cancelled: 'badge-danger',
    urgent: 'badge-danger',
    important: 'badge-warning',
    normal: 'badge-neutral',
  };
  return `<span class="badge ${map[s] || 'badge-neutral'}">${esc(status)}</span>`;
}

export function toast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.append(el);
  setTimeout(() => el.remove(), 4500);
}

export function openModal(title, bodyHtml, wide = false) {
  const modalEl = document.getElementById('dynamic-modal');
  const modalTitleEl = document.getElementById('dynamic-modal-title');
  const modalBodyEl = getModalBodyEl();
  if (!modalEl || !modalTitleEl || !modalBodyEl) return;

  modalEl.classList.toggle('modal-wide', wide);
  modalTitleEl.textContent = title;
  modalBodyEl.innerHTML = bodyHtml;
  modalEl.showModal();
  const firstInput = modalBodyEl.querySelector('input, select, textarea');
  if (firstInput) firstInput.focus();
}

export function closeModal() {
  const modalEl = document.getElementById('dynamic-modal');
  const modalBodyEl = getModalBodyEl();
  if (modalEl?.open) modalEl.close();
  if (modalBodyEl) modalBodyEl.innerHTML = '';
}

export function formatScoreSummary(match, sport) {
  const sd = match.score_details || {};
  if (sd.bye) return 'BYE (Auto-Advance)';
  if (!sport) return '';
  if (sport.scoring_type === 'points' && sd.team_a_total !== undefined) {
    return `${sd.team_a_total} - ${sd.team_b_total}`;
  }
  if (sport.scoring_type === 'sets' && sd.sets_won_a !== undefined) {
    const setsList = (sd.sets || []).map((s) => `${s.a}-${s.b}`).join(', ');
    return `Sets ${sd.sets_won_a}-${sd.sets_won_b}${setsList ? ` (${setsList})` : ''}`;
  }
  if (sport.scoring_type === 'rounds' && sd.total_a !== undefined) {
    return `${sd.total_a} - ${sd.total_b} (${sd.decision || 'PTS'})`;
  }
  if (sport.scoring_type === 'match_points') {
    if (sd.format === 'series_maps' && sd.a_maps_won !== undefined) {
      return `Maps ${sd.a_maps_won} - ${sd.b_maps_won}`;
    }
    if (sd.result) return `Result: ${sd.result}`;
  }
  if (['time_asc', 'distance_desc', 'judged_score'].includes(sport.scoring_type)) {
    const entries = sd.entries || [];
    const leader = entries.find((e) => e.placement === 1);
    return leader ? `1st: ${leader.name} (${leader.result_display})` : `${match.participants?.length || entries.length} entries`;
  }
  return 'Awaiting score';
}

export function renderMatchCompactRow(m) {
  const sport = getSport(m.sport_id);
  const venue = getVenue(m.venue_id);
  const teamA = getTeam(m.team_a_id);
  const teamB = getTeam(m.team_b_id);
  const label = m.match_format === 'heat_race'
    ? `${esc(sport?.name || '')} · ${esc(m.division)} (${esc(m.bracket_slot || 'Heat')})`
    : `${esc(teamA?.name || 'TBD')} vs ${esc(teamB?.name || 'TBD')}`;
  const scoreText = formatScoreSummary(m, sport);

  return `
    <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; padding:0.65rem 0; border-block-end:1px solid var(--border); flex-wrap:wrap;">
      <div>
        <div style="font-weight:600;">${label}</div>
        <div class="hint">${esc(sport?.name || '')} · ${esc(m.division)} · ${esc(venue?.name || 'TBD')} · ${fmtDateTime(m.scheduled_start)}</div>
      </div>
      <div style="display:flex; align-items:center; gap:0.5rem;">
        <span class="small tabular-nums" style="font-weight:600;">${esc(scoreText)}</span>
        ${statusBadgeHtml(m.status)}
        ${can('admin', 'scorekeeper') ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button>` : ''}
      </div>
    </div>
  `;
}
