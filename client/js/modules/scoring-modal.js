/**
 * Shared Dynamic Live Scoring Modal supporting all 7 scoring models +
 * Proposal Data Integrity Audit Reason enforcement for completed matches.
 */

import { SCORING_TYPE_LABELS } from '../config.js';
import { getAthlete, getSport, getTeam, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, openModal, toast } from '../ui.js';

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
  const wasCompleted = match.status === 'completed';

  let bodyInner = '';
  if (st === 'points') {
    const defaultPeriods = Math.max(Number(rules.periods || 4), (sd.team_a_periods || []).length || 1);
    const aArr = sd.team_a_periods || Array(defaultPeriods).fill(0);
    const bArr = sd.team_b_periods || Array(defaultPeriods).fill(0);
    const pLabel = rules.period_label || 'Period';

    bodyInner = `
      <div class="card-header-row" style="margin-block-end:0.65rem;">
        <div><strong>${esc(tA)}</strong> vs <strong>${esc(tB)}</strong></div>
        <div id="live-points-total" class="badge badge-navy tabular-nums">Total: 0 - 0</div>
      </div>
      <div class="score-row hint"><span>${esc(pLabel)}</span><span>${esc(tA)}</span><span>${esc(tB)}</span><span></span></div>
      <div id="periods-list">
        ${aArr.map((valA, idx) => `
          <div class="score-row">
            <span>${esc(pLabel)} ${idx + 1}</span>
            <input type="number" min="0" class="period-a" value="${Number(valA || 0)}">
            <input type="number" min="0" class="period-b" value="${Number(bArr[idx] || 0)}">
            <span class="hint">pts</span>
          </div>
        `).join('')}
      </div>
      <button type="button" id="add-period-btn" class="btn btn-secondary btn-sm">+ Add Overtime / Extra Period</button>
    `;
  } else if (st === 'sets') {
    const maxSets = Number(rules.best_of_sets || 3);
    const existingSets = sd.sets?.length
      ? sd.sets
      : Array.from({ length: maxSets }, (_, i) => ({ set_number: i + 1, a: 0, b: 0 }));

    bodyInner = `
      <div class="card-header-row" style="margin-block-end:0.65rem;">
        <div><strong>${esc(tA)}</strong> vs <strong>${esc(tB)}</strong></div>
        <span class="badge badge-neutral">Best of ${maxSets} (${rules.points_per_set || 25} pts/set)</span>
      </div>
      <div class="score-row hint"><span>Set #</span><span>${esc(tA)}</span><span>${esc(tB)}</span><span></span></div>
      <div id="sets-list">
        ${existingSets.map((s, idx) => `
          <div class="score-row">
            <span>Set ${idx + 1}</span>
            <input type="number" min="0" class="set-a" value="${Number(s.a || 0)}">
            <input type="number" min="0" class="set-b" value="${Number(s.b || 0)}">
            <button type="button" class="btn btn-ghost btn-sm remove-row-btn" aria-label="Remove set">X</button>
          </div>
        `).join('')}
      </div>
      <button type="button" id="add-set-btn" class="btn btn-secondary btn-sm">+ Add Set</button>
    `;
  } else if (st === 'rounds') {
    const numRounds = Number(rules.rounds || 3);
    const existingRounds = sd.rounds?.length
      ? sd.rounds
      : Array.from({ length: numRounds }, (_, i) => ({ round: i + 1, a: 10, b: 9 }));
    const decisions = rules.decisions || ['PTS', 'KO', 'TKO', 'DQ'];

    bodyInner = `
      <div class="card-header-row" style="margin-block-end:0.65rem;">
        <div><strong>${esc(tA)}</strong> vs <strong>${esc(tB)}</strong></div>
        <span class="badge badge-neutral">Combat Bout Scoring</span>
      </div>
      <div id="rounds-list">
        ${existingRounds.map((r, idx) => `
          <div class="score-row">
            <span>Round ${idx + 1}</span>
            <input type="number" min="0" step="0.5" class="rnd-a" value="${Number(r.a || 0)}">
            <input type="number" min="0" step="0.5" class="rnd-b" value="${Number(r.b || 0)}">
            <span class="hint">score</span>
          </div>
        `).join('')}
      </div>
      <div class="form-grid-2" style="margin-block-start:0.65rem;">
        <div class="field">
          <label for="combat-decision">Decision Type</label>
          <select id="combat-decision">
            ${decisions.map((d) => `<option value="${esc(d)}" ${sd.decision === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="combat-winner">Winner Override</label>
          <select id="combat-winner">
            <option value="">Auto by Round Totals</option>
            <option value="team_a" ${sd.winner_side === 'team_a' ? 'selected' : ''}>${esc(tA)}</option>
            <option value="team_b" ${sd.winner_side === 'team_b' ? 'selected' : ''}>${esc(tB)}</option>
          </select>
        </div>
      </div>
    `;
  } else if (st === 'match_points') {
    if (rules.format === 'series_maps') {
      const maps = sd.maps?.length ? sd.maps : [{ map_number: 1, a: 0, b: 0 }, { map_number: 2, a: 0, b: 0 }];
      bodyInner = `
        <div class="card-header-row" style="margin-block-end:0.65rem;">
          <div><strong>${esc(tA)}</strong> vs <strong>${esc(tB)}</strong></div>
          <span class="badge badge-neutral">Best of ${rules.best_of || 3} Series</span>
        </div>
        <div id="maps-list">
          ${maps.map((mp, idx) => `
            <div class="score-row">
              <span>${esc(rules.map_label || 'Game')} ${idx + 1}</span>
              <input type="number" min="0" class="map-a" value="${Number(mp.a || 0)}">
              <input type="number" min="0" class="map-b" value="${Number(mp.b || 0)}">
              <button type="button" class="btn btn-ghost btn-sm remove-row-btn">X</button>
            </div>
          `).join('')}
        </div>
        <button type="button" id="add-map-btn" class="btn btn-secondary btn-sm">+ Add Map / Game</button>
      `;
    } else {
      const cur = sd.result || '1-0';
      bodyInner = `
        <div style="margin-block-end:0.75rem;"><strong>${esc(tA)}</strong> vs <strong>${esc(tB)}</strong></div>
        <fieldset>
          <legend>Chess Match Outcome</legend>
          <div style="display:flex; flex-direction:column; gap:0.5rem;">
            <label class="checkbox-row"><input type="radio" name="chess_result" value="1-0" ${cur === '1-0' ? 'checked' : ''}> <span>${esc(tA)} Wins (1 - 0)</span></label>
            <label class="checkbox-row"><input type="radio" name="chess_result" value="0.5-0.5" ${cur === '0.5-0.5' ? 'checked' : ''}> <span>Draw (0.5 - 0.5)</span></label>
            <label class="checkbox-row"><input type="radio" name="chess_result" value="0-1" ${cur === '0-1' ? 'checked' : ''}> <span>${esc(tB)} Wins (0 - 1)</span></label>
          </div>
        </fieldset>
      `;
    }
  } else {
    let entries = sd.entries?.length
      ? sd.entries
      : (match.participants || []).map((p, idx) => ({
          participant_id: p.id,
          athlete_id: p.athlete_id,
          team_id: p.team_id,
          name: getAthlete(p.athlete_id)?.full_name || getTeam(p.team_id)?.name || `Lane ${p.lane_or_order || idx + 1}`,
          lane: p.lane_or_order || idx + 1,
          status: 'finished',
        }));

    if (!entries.length) {
      const pool = state.athletes.filter((a) => a.primary_sport_id === sport.id).slice(0, 6);
      entries = pool.map((a, idx) => ({
        athlete_id: a.id,
        name: a.full_name,
        lane: idx + 1,
        status: 'finished',
      }));
    }

    const criteriaList = st === 'judged_score' ? (rules.criteria || []) : [];
    const valHeader = st === 'time_asc' ? 'Time (e.g. 10.64 or 1:04.20)' : st === 'distance_desc' ? 'Distance (meters)' : 'Total / Criteria Scores';

    bodyInner = `
      <div class="card-header-row" style="margin-block-end:0.65rem;">
        <div><strong>${esc(match.bracket_slot || 'Heat / Field')}</strong> · ${esc(match.division)}</div>
        <span class="badge badge-neutral">${esc(SCORING_TYPE_LABELS[st] || st)}</span>
      </div>
      <div id="entries-list" style="display:flex; flex-direction:column; gap:0.65rem;">
        ${entries.map((e, idx) => {
          const valDefault = st === 'time_asc'
            ? (e.time_seconds ?? e.time_str ?? '')
            : st === 'distance_desc'
              ? (e.distance_meters ?? '')
              : (e.raw_score ?? '');
          return `
            <div class="card" style="padding:0.75rem; background:var(--frame-bg);" data-entry-row data-participant-id="${esc(e.participant_id || '')}" data-athlete-id="${esc(e.athlete_id || '')}" data-team-id="${esc(e.team_id || '')}" data-name="${esc(e.name)}">
              <div style="display:grid; grid-template-columns:64px 1.2fr 1.2fr 110px; gap:0.5rem; align-items:center;">
                <input type="number" class="ent-lane" min="1" value="${Number(e.lane || idx + 1)}" title="Lane">
                <strong>${esc(e.name)}</strong>
                ${criteriaList.length
                  ? `<input type="number" step="0.01" class="ent-deductions" min="0" value="${Number(e.deductions || 0)}" placeholder="Deductions">`
                  : `<input type="text" class="ent-val" value="${esc(valDefault)}" placeholder="${esc(valHeader)}">`}
                <select class="ent-status">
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
                      <input type="number" min="0" max="${rules.max_score || 100}" step="0.1" class="ent-crit" data-crit="${esc(crit)}" value="${Number(e.criteria_scores?.[crit] ?? 0)}" style="max-inline-size:90px;">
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
      ${wasCompleted ? `
        <div class="status-banner warning">
          <strong>Audit Integrity Rule Active:</strong> Modifying an already finalized result requires an official correction reason.
        </div>
      ` : ''}
      ${bodyInner}
      ${wasCompleted ? `
        <div class="field" style="margin-block-start:0.75rem;">
          <label for="score-correction-reason">Audit Correction Reason (Required) *</label>
          <input type="text" id="score-correction-reason" required placeholder="e.g. Official table scoresheet confirmed updated point total">
        </div>
      ` : ''}
      <div class="field" style="margin-block-start:0.75rem;">
        <label for="score-notes">Scorekeeper Notes</label>
        <input type="text" id="score-notes" value="${esc(sd.notes || '')}" placeholder="Optional match remarks or overtime details">
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="button" id="save-live-btn" class="btn btn-secondary">Save Live Draft</button>
        <button type="submit" class="btn btn-primary">Finalize Result</button>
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
    if (e.target.classList.contains('remove-row-btn')) e.target.closest('.score-row')?.remove();
  });

  const collectAndSubmit = async (finalize) => {
    const correctionReason = document.getElementById('score-correction-reason')?.value.trim() || null;
    if (wasCompleted && !correctionReason) {
      toast('Enter an Audit Correction Reason before modifying a completed match.', 'error');
      document.getElementById('score-correction-reason')?.focus();
      return;
    }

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
      const result = await state.api.submitScore(matchId, { finalize, payload, correction_reason: correctionReason });
      if (result?.match) {
        const idx = state.matches.findIndex((x) => x.id === result.match.id);
        if (idx >= 0) state.matches[idx] = { ...state.matches[idx], ...result.match };
      }
      if (result?.advanced_next_match) {
        const nIdx = state.matches.findIndex((x) => x.id === result.advanced_next_match.id);
        if (nIdx >= 0) state.matches[nIdx] = { ...state.matches[nIdx], ...result.advanced_next_match };
      }
      closeModal();
      await refreshCurrentView();
      await loadAllData();
      await refreshCurrentView();
      toast(finalize ? 'Result finalized and bracket/standings updated!' : 'Live progress saved.', 'success');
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
