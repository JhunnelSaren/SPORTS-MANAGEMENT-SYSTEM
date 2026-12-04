/**
 * Module 10: Tournament Bulletins & Announcements
 */

import { can, loadAllData, refreshCurrentView, state } from '../state.js';
import {
  closeModal,
  esc,
  fmtDateTime,
  getViewContainer,
  openModal,
  statusBadgeHtml,
  toast,
} from '../ui.js';

export function renderAnnouncementsView() {
  const viewContainer = getViewContainer();
  viewContainer.innerHTML = `
    <div class="view-header">
      <div>
        <h1>Tournament Bulletins &amp; Announcements</h1>
        <p class="muted">Official schedule updates, medical notices, and role-specific operational alerts.</p>
      </div>
      ${can('admin') ? '<button type="button" class="btn btn-primary" data-action="open-add-ann">+ Post Announcement</button>' : ''}
    </div>

    <div class="card-grid">
      ${state.announcements.length ? state.announcements.map((a) => `
        <article class="card">
          <div class="card-header-row">
            <h2 style="margin:0; font-size:1.05rem;">${a.is_pinned ? '&#128204; ' : ''}${esc(a.title)}</h2>
            ${statusBadgeHtml(a.priority)}
          </div>
          <p style="margin:0;">${esc(a.body)}</p>
          <div class="card-actions">
            <span class="badge badge-neutral">Audience: ${esc(a.target_role)}</span>
            <span class="hint">${fmtDateTime(a.published_at)}</span>
            ${can('admin') ? `<button type="button" class="btn btn-danger btn-sm" style="margin-inline-start:auto;" data-action="delete-ann" data-ann-id="${esc(a.id)}">Delete</button>` : ''}
          </div>
        </article>
      `).join('') : '<div class="card"><p class="muted">No announcements posted yet.</p></div>'}
    </div>
  `;
}

export function openAddAnnouncementModal() {
  openModal('Post Tournament Announcement', `
    <form id="add-ann-form">
      <div class="field">
        <label for="ann-title">Title *</label>
        <input type="text" id="ann-title" name="title" required>
      </div>
      <div class="field">
        <label for="ann-body">Message *</label>
        <textarea id="ann-body" name="body" required></textarea>
      </div>
      <div class="form-grid-2">
        <div class="field">
          <label for="ann-prio">Priority</label>
          <select id="ann-prio" name="priority">
            <option value="normal">Normal</option>
            <option value="important">Important</option>
            <option value="urgent">Urgent</option>
          </select>
        </div>
        <div class="field">
          <label for="ann-target">Target Audience</label>
          <select id="ann-target" name="target_role">
            <option value="all">All Roles</option>
            <option value="coach">Coaches</option>
            <option value="scorekeeper">Scorekeepers</option>
            <option value="athlete">Athletes</option>
            <option value="admin">Admins Only</option>
          </select>
        </div>
      </div>
      <div class="checkbox-row">
        <input type="checkbox" id="ann-pin" name="is_pinned">
        <label for="ann-pin">Pin bulletin to top</label>
      </div>
      <div class="modal-footer">
        <button type="button" class="btn btn-secondary" data-action="close-modal">Cancel</button>
        <button type="submit" class="btn btn-primary">Publish Bulletin</button>
      </div>
    </form>
  `);

  document.getElementById('add-ann-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    try {
      await state.api.createAnnouncement({
        tournament_id: state.tournaments[0]?.id || null,
        title: f.title.value.trim(),
        body: f.body.value.trim(),
        priority: f.priority.value,
        target_role: f.target_role.value,
        is_pinned: f.is_pinned.checked,
      });
      toast('Announcement published!', 'success');
      closeModal();
      await loadAllData();
      await refreshCurrentView();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

export async function deleteAnnouncementRecord(announcementId) {
  try {
    await state.api.deleteAnnouncement(announcementId);
    toast('Announcement removed.', 'info');
    await loadAllData();
    await refreshCurrentView();
  } catch (err) {
    toast(err.message, 'error');
  }
}
