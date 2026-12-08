/**
 * Shared Schedule Announcement & Role-Targeted Notice Modal.
 * Accessible from Dashboard, Matches, Operations, and the Topbar Notification Popover (Admin only).
 */

import { getActiveEvent, getEventSports, loadAllData, refreshCurrentView, state } from '../state.js';
import { closeModal, esc, openModal, toast, toLocalInputValue } from '../ui.js';

export function openAnnouncementModal(existing = null, defaultCategory = 'schedule') {
  const isEdit = Boolean(existing);
  const activeEv = getActiveEvent();
  const evSports = getEventSports(activeEv);
  const category = existing?.category || defaultCategory;
  const defaultDt = existing?.event_datetime
    ? toLocalInputValue(new Date(existing.event_datetime))
    : '';

  openModal(
    isEdit ? 'Edit Schedule / Notice' : (category === 'schedule' ? 'Announce Schedule to Role' : 'Post Announcement'),
    `
      <form id="ann-form">
        <div class="form-grid-2">
          <div class="field">
            <label for="an-cat">Notice Type *</label>
            <select id="an-cat">
              <option value="schedule" ${category === 'schedule' ? 'selected' : ''}>Schedule Announcement</option>
              <option value="general" ${category === 'general' ? 'selected' : ''}>General Notice</option>
              <option value="alert" ${category === 'alert' ? 'selected' : ''}>Urgent Alert / Change</option>
            </select>
          </div>
          <div class="field">
            <label for="an-role">Target User Role *</label>
            <select id="an-role">
              <option value="all" ${(existing?.target_role || 'all') === 'all' ? 'selected' : ''}>All Users (Admin, Scorekeeper &amp; Athlete)</option>
              <option value="athlete" ${existing?.target_role === 'athlete' ? 'selected' : ''}>Athletes Only</option>
              <option value="scorekeeper" ${existing?.target_role === 'scorekeeper' ? 'selected' : ''}>Scorekeepers Only</option>
              <option value="admin" ${existing?.target_role === 'admin' ? 'selected' : ''}>Admins Only</option>
            </select>
          </div>
        </div>

        <div class="field">
          <label for="an-title">Headline / Title *</label>
          <input id="an-title" required value="${esc(existing?.title || '')}" placeholder="e.g. Basketball Opening Round Schedule — Dec 12">
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label for="an-ev">Linked Event</label>
            <select id="an-ev">
              <option value="">All / General</option>
              ${state.tournaments.map((t) => `<option value="${esc(t.id)}" ${(existing?.tournament_id || activeEv?.id) === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="an-sport">Sport (Optional)</label>
            <select id="an-sport">
              <option value="">All Sports</option>
              ${(evSports.length ? evSports : state.sports).map((s) => `<option value="${esc(s.id)}" ${existing?.sport_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="an-dt">Scheduled Date &amp; Time</label>
            <input type="datetime-local" id="an-dt" value="${esc(defaultDt)}">
          </div>
          <div class="field">
            <label for="an-venue">Venue / Court</label>
            <input id="an-venue" list="an-venue-list" value="${esc(existing?.venue_name || '')}" placeholder="e.g. Main Gym Court A">
            <datalist id="an-venue-list">
              ${state.venues.map((v) => `<option value="${esc(v.name)}"></option>`).join('')}
            </datalist>
          </div>
        </div>

        <div class="field">
          <label for="an-body">Schedule Details / Message *</label>
          <textarea id="an-body" required rows="3" placeholder="Include call time, matchups, jersey color, court assignments, or official instructions...">${esc(existing?.body || '')}</textarea>
        </div>

        <div class="form-grid-2" style="align-items:center;">
          <div class="field">
            <label for="an-pri">Priority</label>
            <select id="an-pri">
              <option value="normal" ${(existing?.priority || 'important') === 'normal' ? 'selected' : ''}>Normal</option>
              <option value="important" ${(existing?.priority || (category === 'schedule' ? 'important' : 'normal')) === 'important' ? 'selected' : ''}>Important</option>
              <option value="urgent" ${existing?.priority === 'urgent' ? 'selected' : ''}>Urgent</option>
            </select>
          </div>
          <label class="checkbox-row" style="margin-block-start:1rem;">
            <input type="checkbox" id="an-pin" ${existing?.is_pinned ? 'checked' : ''}>
            <span>Pin to top of notifications</span>
          </label>
        </div>

        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Save Changes' : 'Publish &amp; Notify'}</button>
        </div>
      </form>
    `,
    true
  );

  document.getElementById('ann-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const dtRaw = document.getElementById('an-dt').value;
    const payload = {
      tournament_id: document.getElementById('an-ev').value || null,
      sport_id: document.getElementById('an-sport').value || null,
      category: document.getElementById('an-cat').value,
      title: document.getElementById('an-title').value.trim(),
      body: document.getElementById('an-body').value.trim(),
      venue_name: document.getElementById('an-venue').value.trim() || null,
      event_datetime: dtRaw ? new Date(dtRaw).toISOString() : null,
      priority: document.getElementById('an-pri').value,
      target_role: document.getElementById('an-role').value,
      is_pinned: document.getElementById('an-pin').checked,
    };
    try {
      if (isEdit) {
        await state.api.updateAnnouncement(existing.id, payload);
        toast('Announcement updated.', 'success');
      } else {
        await state.api.createAnnouncement(payload);
        const targetLbl = payload.target_role === 'all' ? 'all users' : `${payload.target_role}s`;
        toast(`Published & notified ${targetLbl}!`, 'success');
      }
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}
