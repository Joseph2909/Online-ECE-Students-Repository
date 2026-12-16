import { apiRequest } from './api.js';
import {
  approvalLabel,
  approvalStateClass,
  clearChildren,
  contentTypeLabel,
  el,
  roleLabel,
} from './dom.js';
import { initAppShell, openPreviewModal } from './shell.js';

function renderKpis(user, counts, courses) {
  const grid = document.getElementById('dashboard-kpis');
  if (!grid) return;
  clearChildren(grid);

  const lecturerCourseCount =
    user.role === 'lecturer'
      ? courses.filter((c) => c.isAssignedToUser).length
      : courses.length;

  const fourthLabel =
    user.role === 'student'
      ? 'Saved Materials'
      : user.role === 'lecturer'
        ? 'Marking Schemes & Results'
        : 'Audit Records (Schemes/Results)';

  const fourthValue =
    user.role === 'student'
      ? counts.savedCount
      : counts.markingSchemes + counts.results;

  const cells = [
    {
      label: 'Accessible Materials',
      value: counts.totalAccessible,
      note: 'Filtered server-side by role policy',
    },
    {
      label: user.role === 'lecturer' ? 'Assigned ECE Courses' : 'ECE Courses Listed',
      value: lecturerCourseCount,
      note: '100L to 500L curriculum',
    },
    {
      label: 'Lecture Notes & Past Questions',
      value: counts.lectureNotes + counts.pastQuestions,
      note: `${counts.lectureNotes} notes · ${counts.pastQuestions} past questions`,
    },
    {
      label: fourthLabel,
      value: fourthValue,
      note:
        user.role === 'student'
          ? 'Bookmarked by you'
          : user.role === 'admin'
            ? 'View-only audit scope'
            : 'Owned course assessments',
    },
  ];

  for (const item of cells) {
    grid.appendChild(
      el('div', { className: 'kpi-cell' }, [
        el('div', { className: 'kpi-label', text: item.label }),
        el('div', { className: 'kpi-value', text: item.value }),
        el('div', { className: 'kpi-note', text: item.note }),
      ]),
    );
  }
}

function renderPermissionMatrix(activeRole) {
  const tbody = document.getElementById('permission-matrix-body');
  if (!tbody) return;
  clearChildren(tbody);

  const rows = [
    {
      contentType: 'Lecture Notes & Slides',
      student: { text: 'View, Download, Save', cls: 'state-ok' },
      lecturer: { text: 'Upload & Manage (Own Courses)', cls: 'state-ok' },
      admin: { text: 'Full Management (All Courses)', cls: 'state-ok' },
    },
    {
      contentType: 'Past Questions (Approved)',
      student: { text: 'View, Download, Save', cls: 'state-ok' },
      lecturer: { text: 'Upload & Manage (Own Courses)', cls: 'state-ok' },
      admin: { text: 'Approve, Edit, Delete', cls: 'state-ok' },
    },
    {
      contentType: 'Past Questions (Pending / Rejected)',
      student: { text: 'Blocked (403 Forbidden)', cls: 'state-danger' },
      lecturer: { text: 'Upload & Manage (Own Courses)', cls: 'state-warn' },
      admin: { text: 'Moderate & Approve', cls: 'state-ok' },
    },
    {
      contentType: 'Marking Schemes',
      student: { text: 'No Access (403 Forbidden)', cls: 'state-danger' },
      lecturer: { text: 'Upload & Manage (Own Courses)', cls: 'state-ok' },
      admin: { text: 'View-Only Audit (No Edits)', cls: 'state-warn' },
    },
    {
      contentType: 'Results',
      student: { text: 'No Access (403 Forbidden)', cls: 'state-danger' },
      lecturer: { text: 'Upload & Manage (Own Courses)', cls: 'state-ok' },
      admin: { text: 'View-Only Audit (No Edits)', cls: 'state-warn' },
    },
  ];

  for (const r of rows) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', { className: 'cell-title', text: r.contentType }),
        el('td', {
          className: `${r.student.cls}${activeRole === 'student' ? ' mono' : ''}`,
          text: activeRole === 'student' ? `${r.student.text} (You)` : r.student.text,
        }),
        el('td', {
          className: `${r.lecturer.cls}${activeRole === 'lecturer' ? ' mono' : ''}`,
          text: activeRole === 'lecturer' ? `${r.lecturer.text} (You)` : r.lecturer.text,
        }),
        el('td', {
          className: `${r.admin.cls}${activeRole === 'admin' ? ' mono' : ''}`,
          text: activeRole === 'admin' ? `${r.admin.text} (You)` : r.admin.text,
        }),
      ]),
    );
  }
}

function renderRecentMaterials(materials) {
  const tbody = document.getElementById('recent-materials-body');
  if (!tbody) return;
  clearChildren(tbody);

  const previewSlice = materials.slice(0, 6);
  if (previewSlice.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '6',
          className: 'empty-state',
          text: 'No materials accessible for your current role.',
        }),
      ]),
    );
    return;
  }

  for (const item of previewSlice) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [
          el('div', { className: 'cell-title', text: item.title }),
          el('div', {
            className: 'cell-meta',
            text: `${item.uploaderName} · ${item.uploadDate}`,
          }),
        ]),
        el('td', { className: 'mono', text: item.courseCode }),
        el('td', { className: 'mono', text: `${item.level}L` }),
        el('td', { text: contentTypeLabel(item.contentType) }),
        el('td', {
          className: approvalStateClass(item.approvalStatus),
          text: approvalLabel(item.approvalStatus),
        }),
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
          ]),
        ]),
      ]),
    );
  }
}

async function initDashboard() {
  const session = await initAppShell({
    activeNav: 'dashboard',
    breadcrumbText: 'Dashboard',
  });
  if (!session) return;

  const { user, capabilities } = session;

  const titleEl = document.getElementById('dashboard-heading');
  const subtitleEl = document.getElementById('dashboard-subheading');
  const scopeNoticeEl = document.getElementById('role-scope-notice');

  if (titleEl) {
    titleEl.textContent = `${roleLabel(user.role)} Workspace Shell`;
  }
  if (subtitleEl) {
    subtitleEl.textContent =
      'Layout foundation, sample academic records, and live server-enforced permission matrix. Role-specific management dashboards will be added in the next milestone.';
  }
  if (scopeNoticeEl) {
    scopeNoticeEl.textContent = `Active Policy (${roleLabel(user.role)}): ${capabilities.summary}`;
  }

  const uploadBtn = document.getElementById('dashboard-upload-btn');
  if (uploadBtn) {
    if (user.role === 'lecturer' || user.role === 'admin') {
      uploadBtn.hidden = false;
    } else {
      uploadBtn.remove();
    }
  }

  const [materialsRes, coursesRes] = await Promise.all([
    apiRequest('/api/materials'),
    apiRequest('/api/courses'),
  ]);

  if (materialsRes.ok && materialsRes.data) {
    renderKpis(
      user,
      materialsRes.data.counts,
      coursesRes.data?.courses || [],
    );
    renderRecentMaterials(materialsRes.data.materials || []);
  }

  renderPermissionMatrix(user.role);

  const lecturersSection = document.getElementById('admin-lecturers-section');
  if (lecturersSection) {
    if (user.role === 'admin') {
      lecturersSection.hidden = false;
      await loadAdminLecturerApprovals();
    } else {
      lecturersSection.remove();
    }
  }
}

async function loadAdminLecturerApprovals() {
  const tbody = document.getElementById('admin-lecturers-body');
  if (!tbody) return;
  clearChildren(tbody);

  const res = await apiRequest('/api/admin/lecturers');
  const lecturers = res.data?.lecturers || [];
  if (lecturers.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '5',
          className: 'empty-state',
          text: 'No lecturer accounts found.',
        }),
      ]),
    );
    return;
  }

  for (const lec of lecturers) {
    const actions = [];
    if (lec.accountStatus !== 'approved') {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: 'Approve',
          onClick: async () => {
            const patchRes = await apiRequest(
              `/api/admin/lecturers/${encodeURIComponent(lec.id)}`,
              {
                method: 'PATCH',
                body: { accountStatus: 'approved' },
              },
            );
            if (patchRes.ok) {
              await loadAdminLecturerApprovals();
            }
          },
        }),
      );
    }
    if (lec.accountStatus !== 'rejected') {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-danger',
          text: 'Reject',
          onClick: async () => {
            const patchRes = await apiRequest(
              `/api/admin/lecturers/${encodeURIComponent(lec.id)}`,
              {
                method: 'PATCH',
                body: {
                  accountStatus: 'rejected',
                  rejectionReason:
                    'Your lecturer account application was declined by the department administrator.',
                },
              },
            );
            if (patchRes.ok) {
              await loadAdminLecturerApprovals();
            }
          },
        }),
      );
    }

    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [
          el('div', { className: 'cell-title', text: lec.fullName }),
          el('div', { className: 'cell-meta mono', text: lec.identifier }),
        ]),
        el('td', { className: 'mono', text: lec.email }),
        el('td', {
          className: 'mono',
          text: lec.assignedCourses?.length
            ? lec.assignedCourses.join(', ')
            : 'None',
        }),
        el('td', {
          className: approvalStateClass(lec.accountStatus),
          text: approvalLabel(lec.accountStatus),
        }),
        el('td', {}, [el('div', { className: 'action-row' }, actions)]),
      ]),
    );
  }
}

initDashboard();
