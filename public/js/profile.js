import { apiRequest } from './api.js';
import {
  clearChildren,
  contentTypeLabel,
  el,
  roleLabel,
} from './dom.js';
import { initAppShell, openPreviewModal } from './shell.js';

function renderProfileIdentity(user, capabilities) {
  const kvGrid = document.getElementById('profile-kv-grid');
  const policyText = document.getElementById('profile-policy-summary');
  if (policyText) {
    policyText.textContent = capabilities.summary;
  }
  if (!kvGrid) return;
  clearChildren(kvGrid);

  const fields = [
    { label: 'Full Name', value: user.fullName },
    { label: 'University Email', value: user.email, mono: true },
    { label: 'Role', value: roleLabel(user.role) },
    { label: 'Matriculation / Staff ID', value: user.identifier, mono: true },
    { label: 'Department', value: user.department },
    {
      label: user.role === 'student' ? 'Academic Level' : 'Course Scope',
      value:
        user.role === 'student'
          ? `${user.level} Level`
          : user.role === 'lecturer'
            ? user.assignedCourses.join(', ') || 'None assigned'
            : 'All ECE Courses (Audit + Notes/PQ Management)',
      mono: user.role !== 'admin',
    },
  ];

  for (const field of fields) {
    kvGrid.appendChild(
      el('div', {}, [
        el('div', { className: 'kv-label', text: field.label }),
        el('div', {
          className: `kv-value${field.mono ? ' mono' : ''}`,
          text: field.value,
        }),
      ]),
    );
  }
}

async function renderRoleScopeSection(user) {
  const titleEl = document.getElementById('profile-scope-title');
  const captionEl = document.getElementById('profile-scope-caption');
  const container = document.getElementById('profile-scope-body');
  if (!container) return;
  clearChildren(container);

  if (user.role === 'student') {
    if (titleEl) titleEl.textContent = 'Saved Study Materials';
    if (captionEl) {
      captionEl.textContent =
        'Lecture notes and approved past questions bookmarked to your student account.';
    }

    const res = await apiRequest('/api/saved');
    const saved = res.data?.saved || [];
    if (saved.length === 0) {
      container.appendChild(
        el('div', {
          className: 'empty-state',
          text: 'You have not saved any materials yet. Visit the Materials page to bookmark items.',
        }),
      );
      return;
    }

    const tableWrap = el('div', { className: 'table-wrap' });
    const table = el('table', { className: 'data-table' }, [
      el('thead', {}, [
        el('tr', {}, [
          el('th', { text: 'Title' }),
          el('th', { text: 'Course' }),
          el('th', { text: 'Type' }),
          el('th', { className: 'num-col', text: 'Actions' }),
        ]),
      ]),
      el(
        'tbody',
        {},
        saved.map((item) =>
          el('tr', {}, [
            el('td', { className: 'cell-title', text: item.title }),
            el('td', { className: 'mono', text: item.courseCode }),
            el('td', { text: contentTypeLabel(item.contentType) }),
            el('td', {}, [
              el('div', { className: 'action-row' }, [
                el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'View',
                  onClick: () => openPreviewModal(item),
                }),
                el('a', {
                  href: `/api/materials/${encodeURIComponent(item.id)}/download`,
                  className: 'btn btn-sm',
                  text: 'Download',
                }),
                el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Remove',
                  onClick: async () => {
                    await apiRequest(`/api/saved/${encodeURIComponent(item.id)}`, {
                      method: 'DELETE',
                    });
                    await renderRoleScopeSection(user);
                  },
                }),
              ]),
            ]),
          ]),
        ),
      ),
    ]);
    tableWrap.appendChild(table);
    container.appendChild(tableWrap);
    return;
  }

  if (user.role === 'lecturer') {
    if (titleEl) titleEl.textContent = 'Assigned ECE Courses';
    if (captionEl) {
      captionEl.textContent =
        'File uploads and edits are enforced by the server strictly within these courses.';
    }
    const res = await apiRequest('/api/courses');
    const assigned = (res.data?.courses || []).filter((c) => c.isAssignedToUser);

    const tableWrap = el('div', { className: 'table-wrap' });
    tableWrap.appendChild(
      el('table', { className: 'data-table' }, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', { text: 'Course Code' }),
            el('th', { text: 'Course Title' }),
            el('th', { text: 'Level' }),
            el('th', { text: 'Semester' }),
          ]),
        ]),
        el(
          'tbody',
          {},
          assigned.map((c) =>
            el('tr', {}, [
              el('td', { className: 'mono cell-title', text: c.code }),
              el('td', { text: c.title }),
              el('td', { className: 'mono', text: `${c.level}L` }),
              el('td', { text: `${c.semester} Semester` }),
            ]),
          ),
        ),
      ]),
    );
    container.appendChild(tableWrap);
    return;
  }

  if (titleEl) titleEl.textContent = 'Departmental Audit Boundaries';
  if (captionEl) {
    captionEl.textContent =
      'Summary of administrative moderation rights and audit-only protections.';
  }
  container.appendChild(
    el('div', {
      className: 'notice',
      text: 'Admins can approve, reject, edit, and delete Lecture Notes & Slides and Past Questions across 100L–500L courses. Marking Schemes and Results are strictly view-only audit records and cannot be modified or deleted by Admin.',
    }),
  );
}

async function initProfilePage() {
  const session = await initAppShell({
    activeNav: 'profile',
    breadcrumbText: 'Profile',
  });
  if (!session) return;

  renderProfileIdentity(session.user, session.capabilities);
  await renderRoleScopeSection(session.user);

  const signoutBtn = document.getElementById('profile-signout-btn');
  signoutBtn?.addEventListener('click', async () => {
    await apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
    window.location.href = '/login.html';
  });
}

initProfilePage();
