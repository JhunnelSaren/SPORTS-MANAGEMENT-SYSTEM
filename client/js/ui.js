/**
 * Shared DOM helpers, XSS escaping, sortable tables, native dialogs, and score formatting.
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
    completed: 'badge-mint',
    approved: 'badge-mint',
    present: 'badge-mint',
    scheduled: 'badge-navy',
    active: 'badge-mint',
    available: 'badge-mint',
    upcoming: 'badge-cerulean',
    pending: 'badge-warning',
    excused: 'badge-warning',
    checked_out: 'badge-warning',
    maintenance: 'badge-danger',
    rejected: 'badge-danger',
    absent: 'badge-danger',
    inactive: 'badge-neutral',
    postponed: 'badge-warning',
    cancelled: 'badge-danger',
    urgent: 'badge-danger',
    important: 'badge-warning',
    normal: 'badge-neutral',
    schedule: 'badge-cerulean',
    alert: 'badge-danger',
    general: 'badge-navy',
    disabled: 'badge-danger',
    deactivated: 'badge-danger',
  };
  return `<span class="badge ${map[s] || 'badge-neutral'}">${esc(status)}</span>`;
}

export function sortableTh(tableId, colIdx, label, dataType = 'text') {
  return `<th scope="col" data-type="${dataType}" data-col="${colIdx}"><button type="button" class="sort-btn" commandfor="${esc(tableId)}" command="--sort"><span>${esc(label)}</span><span aria-hidden="true">&#8645;</span></button></th>`;
}

export function initSortableTables(root = document) {
  const supportsCommand = 'commandForElement' in HTMLButtonElement.prototype;
  root.querySelectorAll('table[data-sortable]').forEach((table) => {
    if (table.dataset.sortBound === '1') return;
    table.dataset.sortBound = '1';

    let announcer = document.getElementById('table-sort-status');
    if (!announcer) {
      announcer = document.createElement('div');
      announcer.id = 'table-sort-status';
      announcer.className = 'visually-hidden';
      announcer.setAttribute('role', 'status');
      announcer.setAttribute('aria-live', 'polite');
      document.body.append(announcer);
    }

    const performSort = (th) => {
      if (!th) return;
      const tbody = table.tBodies[0];
      if (!tbody) return;
      const colIdx = Number(th.dataset.col ?? [...th.parentElement.children].indexOf(th));
      const dataType = th.dataset.type || 'text';
      const nextDir = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';

      table.querySelectorAll('thead th[aria-sort]').forEach((h) => {
        if (h !== th) h.removeAttribute('aria-sort');
      });
      th.setAttribute('aria-sort', nextDir);

      const rows = [...tbody.rows];
      rows.sort((a, b) => {
        const av = a.cells[colIdx]?.dataset.sortVal ?? a.cells[colIdx]?.textContent.trim() ?? '';
        const bv = b.cells[colIdx]?.dataset.sortVal ?? b.cells[colIdx]?.textContent.trim() ?? '';
        let cmp = 0;
        if (dataType === 'number') {
          const an = parseFloat(String(av).replace(/[^0-9.-]/g, ''));
          const bn = parseFloat(String(bv).replace(/[^0-9.-]/g, ''));
          cmp = (Number.isNaN(an) ? -Infinity : an) - (Number.isNaN(bn) ? -Infinity : bn);
        } else {
          cmp = String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: 'base' });
        }
        return nextDir === 'ascending' ? cmp : -cmp;
      });

      const reorder = () => {
        for (const r of rows) {
          if (typeof tbody.moveBefore === 'function') tbody.moveBefore(r, null);
          else tbody.append(r);
        }
      };

      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      if (!reduceMotion && typeof document.startViewTransition === 'function') {
        document.startViewTransition(reorder);
      } else {
        reorder();
      }
      const labelText = th.querySelector('.sort-btn span')?.textContent || 'Column';
      announcer.textContent = `${labelText} sorted ${nextDir}`;
    };

    if (supportsCommand) {
      table.addEventListener('command', (e) => {
        if (e.command !== '--sort') return;
        performSort(e.source?.closest('th'));
      });
    } else {
      table.addEventListener('click', (e) => {
        const btn = e.target.closest('button.sort-btn');
        if (btn && table.contains(btn)) performSort(btn.closest('th'));
      });
    }
  });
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

export function bindSearchInput(inputId, onUpdate, rerenderFn) {
  const el = document.getElementById(inputId);
  if (!el) return;
  el.addEventListener('input', async (e) => {
    const pos = e.target.selectionStart ?? e.target.value.length;
    onUpdate(e.target.value);
    await rerenderFn();
    const next = document.getElementById(inputId);
    if (next) {
      next.focus();
      if (typeof next.setSelectionRange === 'function') {
        try {
          next.setSelectionRange(pos, pos);
        } catch {}
      }
    }
  });
}

export function formatScoreSummary(match, sport) {
  const sd = match.score_details || {};
  if (sd.bye) return 'BYE';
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
    if (sd.result) return `Result ${sd.result}`;
  }
  if (['time_asc', 'distance_desc', 'judged_score'].includes(sport.scoring_type)) {
    const entries = sd.entries || [];
    const leader = entries.find((e) => e.placement === 1);
    return leader ? `1st: ${leader.name} (${leader.result_display})` : `${match.participants?.length || entries.length} lanes`;
  }
  return 'Scheduled';
}

export function renderMatchCompactRow(m) {
  const sport = getSport(m.sport_id);
  const venue = getVenue(m.venue_id);
  const teamA = getTeam(m.team_a_id);
  const teamB = getTeam(m.team_b_id);
  const label = m.match_format === 'heat_race'
    ? `${esc(sport?.name || '')} · ${esc(m.bracket_slot || 'Heat')}`
    : `${esc(teamA?.name || 'TBD')} vs ${esc(teamB?.name || 'TBD')}`;
  const scoreText = formatScoreSummary(m, sport);
  const initials = (teamA?.short_code || sport?.sport_code || 'GM').slice(0, 3).toUpperCase();

  const badgeBg = teamA?.color_hex || 'var(--navy)';
  return `
    <div class="feed-pill-row">
      <div class="feed-pill-left">
        <span class="avatar-circle" style="background:${esc(badgeBg)}; color:#ffffff;">${esc(initials)}</span>
        <div style="min-inline-size:0;">
          <div style="font-weight:700; font-size:0.86rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${label}</div>
          <div class="hint">${esc(sport?.name || '')} · ${esc(venue?.name || 'TBD')} · ${fmtDateTime(m.scheduled_start)}</div>
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:0.4rem; flex-shrink:0;">
        <span class="badge badge-cerulean tabular-nums">${esc(scoreText)}</span>
        ${can('admin', 'scorekeeper') && (m.match_format === 'heat_race' || (m.team_a_id && m.team_b_id)) ? `<button type="button" class="btn btn-secondary btn-sm" data-action="open-score-modal" data-match-id="${esc(m.id)}">Score</button>` : ''}
      </div>
    </div>
  `;
}
