/**
 * Module 7: Dynamic Live Scoring Console & Sport-Adaptive Score Entry Modal
 */

import { SCORING_TYPE_LABELS } from '../config.js';
import { can, getAthlete, getSport, getTeam, getVenue, loadAllData, refreshCurrentView, state } from '../state.js';
import {
  closeModal,
  esc,
  formatScoreSummary,
  getViewContainer,
  openModal,
  statusBadgeHtml,
  toast,
} from '../ui.js';

export function renderScoringView() {
  const viewContainer = getViewContainer();
  const spFilter = state.filters.scoringSportId;
  const sorted = [...state.matches]
    .filter((m) => !spFilter || m.sport_id === spFilter)
    .sort((a, b) => {
      const rank = { live: 0, scheduled: 1, completed: 2, postponed: 3, cancelled: 4 };
      return (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    });

  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Live Scoreboard Entry</h1>
        <p class="muted">Pick any scheduled or live game and click Enter Score — the scorecard adapts to each sport automatically.</p>
      </div>
      <select id="scoring-sport-filter" aria-label="Filter scoring console by sport" style="max-inline-size:260px;">
        <option value="">All Sports</option>
        ${state.sports.map((s) => `<option value="${esc(s.id)}" ${spFilter === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
      </select>
    </div>

    <div class="card-grid">
      ${sorted.map((m) => {
        const sp = getSport(m.sport_id);
        const vn = getVenue(m.venue_id);
        const tA = getTeam(m.team_a_id);
        const tB = getTeam(m.team_b_id);
        return `
          <article class="card">
            <div class="card-header-row">
              <div>
                <h2 style="margin:0; font-size:1rem;">${esc(sp?.name || '')} · ${esc(m.division)}</h2>
                <span class="hint">${esc(m.bracket_slot || '')} · ${esc(vn?.name || 'TBD')}</span>
              </div>
              ${statusBadgeHtml(m.status)}
            </div>
            <div style="font-weight:700; font-size:1.05rem;">
              ${m.match_format === 'heat_race'
                ? 'Multi-Participant Heat / Event'
                : `${esc(tA?.name || 'TBD')} vs ${esc(tB?.name || 'TBD')}`}
            </div>
            <div class="small tabular-nums" style="padding:0.5rem 0.7rem; background:var(--surface-alt); border-radius:var(--radius-sm);">
              ${esc(formatScoreSummary(m, sp))}
            </div>
            <div class="card-actions">
              <span class="badge badge-neutral">${esc(SCORING_TYPE_LABELS[sp?.scoring_type] || sp?.scoring_type || '')}</span>
              ${can('admin', 'scorekeeper')
                ? `<button type="button" class="btn btn-primary btn-sm" style="margin-inline-start:auto;" data-action="open-score-modal" data-match-id="${esc(m.id)}">Enter Score</button>`
                : ''}
            </div>
          </article>
        `;
      }).join('')}
    </div>
  `;

  document.getElementById('scoring-sport-filter').addEventListener('change', (e) => {
    state.filters.scoringSportId = e.target.value;
    renderScoringView();
  });
}

export function openDynamicScoreModal(matchId) {
  const match = state.matches.find((m) => m.id === matchId);
  if (!match) return;
  const sport = getSport(match.sport_id);
  if (!sport) return;

  const tA = getTeam(match.team_a_id)?.name || 'Side A';
  const tB = getTeam(match.team_b_id)?.name || 'Side B';
  const sd = match.score_details || {};
  const rules = sport.rules_config || {};
  const st = sport.scoring_type;

  let bodyInner = '';
  if (st === 'points') {
    const defaultPeriods = Math.max(Number(rules.periods || 4), (sd.team_a_periods || []).length || 1);
    const aArr = sd.team_a_periods || Array(defaultPeriods).fill(0);
    const bArr = sd.team_b_periods || Array(defaultPeriods).fill(0);
    const pLabel = rules.period_label || 'Period';

    bodyInner = `
      <div class="card-header-row" style="margin-block-end:0.75rem;">
        <strong>${esc(tA)} vs ${esc(tB)}</strong>
        <strong id="live-points-total" class="tabular-nums">Total: 0 - 0</strong>
      </div>
      <div id="periods-list">
        ${aArr.map((av, i) => `
          <div class="score-row">
            <span>${esc(pLabel)} ${i + 1}</span>
            <input type="number" min="0" class="period-a" value="${Number(av || 0)}" aria-label="${esc(tA)} ${esc(pLabel)} ${i + 1}">
            <input type="number" min="0" class="period-b" value="${Number(bArr[i] || 0)}" aria-label="${esc(tB)} ${esc(pLabel)} ${i + 1}">
            <span class="hint">pts</span>
          </div>
        `).join('')}
      </div>
      <button type="button" id="add-period-btn" class="btn btn-secondary btn-sm">+ Add Overtime / Extra ${esc(pLabel)}</button>
    `;
  } else if (st === 'sets') {
    const sets = sd.sets?.length ? sd.sets : [{ set_number: 1, a: 0, b: 0 }];
    bodyInner = `
      <div class="card-header-row" style="margin-block-end:0.75rem;">
        <strong>${esc(tA)} vs ${esc(tB)}</strong>
        <span class="hint">Best of ${rules.best_of_sets || 3} · Target ${rules.points_per_set || 21}</span>
      </div>
      <div id="sets-list">
        ${sets.map((s, idx) => `
          <div class="score-row">
            <span>Set ${idx + 1}</span>
            <input type="number" min="0" class="set-a" value="${Number(s.a || 0)}" aria-label="${esc(tA)} Set ${idx + 1}">
            <input type="number" min="0" class="set-b" value="${Number(s.b || 0)}" aria-label="${esc(tB)} Set ${idx + 1}">
            <button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>
          </div>
        `).join('')}
      </div>
      <button type="button" id="add-set-btn" class="btn btn-secondary btn-sm">+ Add Set</button>
    `;
  } else if (st === 'rounds') {
    const rndCount = Number(rules.rounds || 3);
    const rounds = sd.rounds?.length ? sd.rounds : Array.from({ length: rndCount }, (_, i) => ({ round: i + 1, a: 0, b: 0 }));
    const decisions = rules.decisions || ['PTS', 'KO', 'TKO', 'RSC', 'DQ', 'WD'];
    bodyInner = `
      <p><strong>${esc(tA)} vs ${esc(tB)}</strong></p>
      <div id="rounds-list">
        ${rounds.map((r, i) => `
          <div class="score-row">
            <span>Round ${i + 1}</span>
            <input type="number" min="0" step="0.5" class="rnd-a" value="${Number(r.a || 0)}" aria-label="${esc(tA)} Round ${i + 1}">
            <input type="number" min="0" step="0.5" class="rnd-b" value="${Number(r.b || 0)}" aria-label="${esc(tB)} Round ${i + 1}">
            <span class="hint">pts</span>
          </div>
        `).join('')}
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label for="combat-decision">Decision Method</label>
          <select id="combat-decision">
            ${decisions.map((d) => `<option value="${esc(d)}" ${sd.decision === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="combat-winner">Explicit / Stoppage Winner (Optional)</label>
          <select id="combat-winner">
            <option value="">Auto from Round Totals</option>
            <option value="team_a" ${sd.winner_side === 'team_a' ? 'selected' : ''}>${esc(tA)}</option>
            <option value="team_b" ${sd.winner_side === 'team_b' ? 'selected' : ''}>${esc(tB)}</option>
          </select>
        </div>
      </div>
    `;
  } else if (st === 'match_points') {
    if (rules.format === 'series_maps') {
      const maps = sd.maps?.length ? sd.maps : [{ map_number: 1, a: 0, b: 0, notes: '' }];
      const label = rules.map_label || 'Game';
      bodyInner = `
        <p><strong>${esc(tA)} vs ${esc(tB)}</strong> · Best of ${rules.best_of || 3} ${esc(label)}s</p>
        <div id="maps-list">
          ${maps.map((m, idx) => `
            <div class="score-row">
              <span>${esc(label)} ${idx + 1}</span>
              <input type="number" min="0" class="map-a" value="${Number(m.a || 0)}" aria-label="${esc(tA)} ${esc(label)} ${idx + 1}">
              <input type="number" min="0" class="map-b" value="${Number(m.b || 0)}" aria-label="${esc(tB)} ${esc(label)} ${idx + 1}">
              <button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>
            </div>
          `).join('')}
        </div>
        <button type="button" id="add-map-btn" class="btn btn-secondary btn-sm">+ Add ${esc(label)}</button>
      `;
    } else {
      const cur = sd.result || '';
      bodyInner = `
        <p><strong>${esc(tA)} (White / A) vs ${esc(tB)} (Black / B)</strong></p>
        <fieldset>
          <legend>Chess Match Outcome (1 / 0.5 / 0)</legend>
          <label class="checkbox-row"><input type="radio" name="chess_result" value="1-0" ${cur === '1-0' ? 'checked' : ''}> 1 - 0 (${esc(tA)} Wins)</label>
          <label class="checkbox-row"><input type="radio" name="chess_result" value="0.5-0.5" ${cur === '0.5-0.5' ? 'checked' : ''}> 0.5 - 0.5 (Draw)</label>
          <label class="checkbox-row"><input type="radio" name="chess_result" value="0-1" ${cur === '0-1' ? 'checked' : ''}> 0 - 1 (${esc(tB)} Wins)</label>
        </fieldset>
      `;
    }
  } else {
    const sourceEntries = sd.entries?.length
      ? sd.entries
      : (match.participants || []).map((p, idx) => ({
          participant_id: p.id,
          athlete_id: p.athlete_id,
          team_id: p.team_id,
          name: getAthlete(p.athlete_id)?.full_name || getTeam(p.team_id)?.name || `Lane ${idx + 1}`,
          lane: p.lane_or_order || idx + 1,
          time_seconds: p.result_value || '',
          distance_meters: p.result_value || '',
          raw_score: p.result_value || '',
          deductions: 0,
          status: p.status === 'registered' ? 'finished' : p.status,
        }));

    const sportAthletes = state.athletes.filter((a) => a.primary_sport_id === sport.id);
    const fallbackAthletes = sportAthletes.length ? sportAthletes : state.athletes.slice(0, 4);
    const rowsData = sourceEntries.length
      ? sourceEntries
      : fallbackAthletes.map((a, idx) => ({
          athlete_id: a.id,
          name: a.full_name,
          lane: idx + 1,
          status: 'finished',
        }));

    const criteriaList = st === 'judged_score' && Array.isArray(rules.criteria) ? rules.criteria : [];
    const valueLabel = st === 'time_asc' ? 'Time (sec or mm:ss.ms)' : st === 'distance_desc' ? 'Best Distance (m)' : 'Total Score';
    bodyInner = `
      <p class="hint">
        ${criteriaList.length
          ? `Judged criteria (${criteriaList.map(esc).join(', ')}) — max ${rules.max_score || 10} per criterion.`
          : 'Enter results per lane/competitor. Python auto-ranks 1st, 2nd, 3rd and assigns medal points.'}
      </p>
      <div id="heat-entries-list">
        ${rowsData.map((e, idx) => {
          const val = st === 'time_asc'
            ? (e.time_seconds ?? '')
            : st === 'distance_desc'
              ? (e.distance_meters ?? '')
              : (e.net_score ?? e.raw_score ?? '');
          return `
            <div style="padding:0.5rem 0; border-block-end:1px solid var(--border);" data-entry-row data-athlete-id="${esc(e.athlete_id || '')}" data-team-id="${esc(e.team_id || '')}" data-participant-id="${esc(e.participant_id || '')}" data-name="${esc(e.name || '')}">
              <div class="score-row" style="grid-template-columns: 56px 1fr 130px 110px; margin-block-end: ${criteriaList.length ? '0.4rem' : '0'};">
                <input type="number" min="1" class="ent-lane" value="${Number(e.lane || idx + 1)}" aria-label="Lane">
                <strong>${esc(e.name || `Competitor ${idx + 1}`)}</strong>
                ${criteriaList.length
                  ? `<input type="number" min="0" step="0.1" class="ent-deductions" placeholder="Deductions" value="${Number(e.deductions || 0)}" aria-label="Deductions">`
                  : `<input type="text" class="ent-val" placeholder="${esc(valueLabel)}" value="${esc(val)}" aria-label="${esc(valueLabel)}">`}
                <select class="ent-status" aria-label="Entry status">
                  <option value="finished" ${e.status === 'finished' ? 'selected' : ''}>Finished</option>
                  <option value="dns" ${e.status === 'dns' ? 'selected' : ''}>DNS</option>
                  <option value="dnf" ${e.status === 'dnf' ? 'selected' : ''}>DNF</option>
                  <option value="dq" ${e.status === 'dq' ? 'selected' : ''}>DQ</option>
                </select>
              </div>
              ${criteriaList.length ? `
                <div class="form-grid-2">
                  ${criteriaList.map((crit) => `
                    <label class="small" style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem;">
                      <span>${esc(crit)}</span>
                      <input type="number" min="0" max="${rules.max_score || 100}" step="0.1" class="ent-crit" data-crit="${esc(crit)}" value="${Number(e.criteria_scores?.[crit] ?? 0)}" style="max-inline-size:90px; min-block-size:36px;">
                    </label>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  openModal(`Live Scoring · ${sport.name}`, `
    <form id="dynamic-score-form">
      ${bodyInner}
      <div class="field" style="margin-block-start:0.75rem;">
        <label for="score-notes">Official Scorekeeper Notes</label>
        <input type="text" id="score-notes" value="${esc(sd.notes || '')}" placeholder="Optional match remarks or overtime notes">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="button" id="save-live-btn" class="btn btn-secondary">Save Live Progress</button>
        <button type="submit" class="btn btn-primary">Finalize &amp; Publish Result</button>
      </div>
    </form>
  `, true);

  const formEl = document.getElementById('dynamic-score-form');

  if (st === 'points') {
    const updateSum = () => {
      const aSum = Array.from(formEl.querySelectorAll('.period-a')).reduce((s, el) => s + Number(el.value || 0), 0);
      const bSum = Array.from(formEl.querySelectorAll('.period-b')).reduce((s, el) => s + Number(el.value || 0), 0);
      document.getElementById('live-points-total').textContent = `Total: ${aSum} - ${bSum}`;
    };
    formEl.addEventListener('input', updateSum);
    updateSum();
    document.getElementById('add-period-btn').addEventListener('click', () => {
      const list = document.getElementById('periods-list');
      const idx = list.children.length + 1;
      const div = document.createElement('div');
      div.className = 'score-row';
      div.innerHTML = `<span>Extra ${idx}</span><input type="number" min="0" class="period-a" value="0"><input type="number" min="0" class="period-b" value="0"><span class="hint">pts</span>`;
      list.append(div);
      updateSum();
    });
  }

  if (st === 'sets') {
    document.getElementById('add-set-btn').addEventListener('click', () => {
      const list = document.getElementById('sets-list');
      const idx = list.children.length + 1;
      const div = document.createElement('div');
      div.className = 'score-row';
      div.innerHTML = `<span>Set ${idx}</span><input type="number" min="0" class="set-a" value="0"><input type="number" min="0" class="set-b" value="0"><button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>`;
      list.append(div);
    });
  }

  if (st === 'match_points' && rules.format === 'series_maps') {
    document.getElementById('add-map-btn').addEventListener('click', () => {
      const list = document.getElementById('maps-list');
      const idx = list.children.length + 1;
      const div = document.createElement('div');
      div.className = 'score-row';
      div.innerHTML = `<span>${esc(rules.map_label || 'Game')} ${idx}</span><input type="number" min="0" class="map-a" value="0"><input type="number" min="0" class="map-b" value="0"><button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>`;
      list.append(div);
    });
  }

  formEl.addEventListener('click', (e) => {
    if (e.target.classList.contains('remove-row-btn')) {
      e.target.closest('.score-row')?.remove();
    }
  });

  const collectAndSubmit = async (finalize) => {
    const payload = { notes: document.getElementById('score-notes').value.trim() || null };
    if (st === 'points') {
      payload.team_a_periods = Array.from(formEl.querySelectorAll('.period-a')).map((el) => Number(el.value || 0));
      payload.team_b_periods = Array.from(formEl.querySelectorAll('.period-b')).map((el) => Number(el.value || 0));
    } else if (st === 'sets') {
      payload.sets = Array.from(formEl.querySelectorAll('#sets-list .score-row')).map((row, idx) => ({
        set_number: idx + 1,
        a: Number(row.querySelector('.set-a').value || 0),
        b: Number(row.querySelector('.set-b').value || 0),
      }));
    } else if (st === 'rounds') {
      payload.rounds = Array.from(formEl.querySelectorAll('#rounds-list .score-row')).map((row, idx) => ({
        round: idx + 1,
        a: Number(row.querySelector('.rnd-a').value || 0),
        b: Number(row.querySelector('.rnd-b').value || 0),
      }));
      payload.decision = document.getElementById('combat-decision').value;
      const w = document.getElementById('combat-winner').value;
      if (w) payload.winner_side = w;
    } else if (st === 'match_points') {
      if (rules.format === 'series_maps') {
        payload.maps = Array.from(formEl.querySelectorAll('#maps-list .score-row')).map((row, idx) => ({
          map_number: idx + 1,
          a: Number(row.querySelector('.map-a').value || 0),
          b: Number(row.querySelector('.map-b').value || 0),
        }));
      } else {
        const checked = formEl.querySelector('input[name="chess_result"]:checked');
        if (checked) payload.result = checked.value;
      }
    } else {
      payload.entries = Array.from(formEl.querySelectorAll('[data-entry-row]')).map((row) => {
        const valInput = row.querySelector('.ent-val');
        const valStr = valInput ? valInput.value.trim() : '';
        const critInputs = row.querySelectorAll('.ent-crit');
        const entry = {
          participant_id: row.dataset.participantId || null,
          athlete_id: row.dataset.athleteId || null,
          team_id: row.dataset.teamId || null,
          name: row.dataset.name,
          lane: Number(row.querySelector('.ent-lane').value || 1),
          status: row.querySelector('.ent-status').value,
        };
        if (st === 'time_asc' && valStr) entry.time_str = valStr;
        if (st === 'distance_desc' && valStr) entry.distance_meters = Number(valStr);
        if (st === 'judged_score') {
          const dedInput = row.querySelector('.ent-deductions');
          if (dedInput) entry.deductions = Number(dedInput.value || 0);
          if (critInputs.length) {
            entry.criteria_scores = {};
            critInputs.forEach((ci) => {
              entry.criteria_scores[ci.dataset.crit] = Number(ci.value || 0);
            });
          } else if (valStr) {
            entry.raw_score = Number(valStr);
          }
        }
        return entry;
      });
    }

    try {
      await state.api.submitScore(matchId, { finalize, payload });
      toast(finalize ? 'Match finalized and standings updated!' : 'Live score saved.', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  document.getElementById('save-live-btn').addEventListener('click', () => collectAndSubmit(false));
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    collectAndSubmit(true);
  });
}
