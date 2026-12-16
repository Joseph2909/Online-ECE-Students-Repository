import { apiRequest } from './api.js';
import {
  approvalLabel,
  approvalStateClass,
  clearChildren,
  contentTypeLabel,
  el,
  formatBytes,
  roleLabel,
} from './dom.js';
import {
  openDeleteConfirmModal,
  openEditMaterialModal,
  openUploadMaterialModal,
} from './materialModals.js';
import { initAppShell, openPreviewModal } from './shell.js';

const STUDENT_VIEW_KEY = 'iuo_ece_student_view_mode';

let activeSession = null;
let cachedCourses = [];
let studentSavedItems = [];
let studentViewMode =
  localStorage.getItem(STUDENT_VIEW_KEY) === 'list' ? 'list' : 'grid';

function showLecturerFeedback(message, isError = false) {
  const box = document.getElementById('lecturer-uploads-feedback');
  if (!box) return;
  box.hidden = false;
  box.className = `notice ${isError ? 'notice-error' : 'notice-ok'}`;
  box.textContent = message;
}

function showStudentSavedFeedback(message, isError = false) {
  const box = document.getElementById('student-saved-feedback');
  if (!box) return;
  box.hidden = false;
  box.className = `notice ${isError ? 'notice-error' : 'notice-ok'}`;
  box.textContent = message;
}

function renderKpis(user, counts, courses) {
  const grid = document.getElementById('dashboard-kpis');
  if (!grid) return;
  clearChildren(grid);

  const lecturerCourseCount =
    user.role === 'lecturer'
      ? courses.filter((c) => c.isAssignedToUser).length
      : courses.length;

  let cells;
  if (user.role === 'student') {
    cells = [
      {
        label: 'Saved to Dashboard',
        value: counts.savedCount ?? studentSavedItems.length,
        note: 'Bookmarked study files',
      },
      {
        label: 'Lecture Notes & Slides',
        value: counts.lectureNotes ?? 0,
        note: 'Available across ECE levels',
      },
      {
        label: 'Approved Past Questions',
        value: counts.pastQuestions ?? 0,
        note: 'Verified departmental papers',
      },
      {
        label: 'ECE Courses Listed',
        value: courses.length,
        note: '100L to 500L curriculum',
      },
    ];
  } else if (user.role === 'lecturer') {
    cells = [
      {
        label: 'My Uploaded Materials',
        value: counts.myUploadsCount ?? 0,
        note: 'Files uploaded by your account',
      },
      {
        label: 'Courses You Teach',
        value: lecturerCourseCount,
        note: 'Configurable on your Profile page',
      },
      {
        label: 'Pending Past Questions',
        value: counts.pendingPastQuestionsCount ?? 0,
        note: 'Awaiting approval in your courses',
      },
      {
        label: 'Marking Schemes & Results',
        value: (counts.markingSchemes ?? 0) + (counts.results ?? 0),
        note: 'Scoped strictly to your courses',
      },
    ];
  } else {
    cells = [
      {
        label: 'Accessible Materials',
        value: counts.totalAccessible ?? 0,
        note: 'Filtered server-side by role policy',
      },
      {
        label: 'ECE Courses Listed',
        value: lecturerCourseCount,
        note: '100L to 500L curriculum',
      },
      {
        label: 'Lecture Notes & Past Questions',
        value: (counts.lectureNotes ?? 0) + (counts.pastQuestions ?? 0),
        note: `${counts.lectureNotes ?? 0} notes · ${counts.pastQuestions ?? 0} past questions`,
      },
      {
        label: 'Audit Records (Schemes/Results)',
        value: (counts.markingSchemes ?? 0) + (counts.results ?? 0),
        note: 'View-only audit scope',
      },
    ];
  }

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

function getFilteredStudentSaved() {
  const search =
    document.getElementById('saved-filter-search')?.value.trim().toLowerCase() || '';
  const level = document.getElementById('saved-filter-level')?.value || '';
  const semester = document.getElementById('saved-filter-semester')?.value || '';
  const contentType = document.getElementById('saved-filter-type')?.value || '';

  return studentSavedItems.filter((item) => {
    if (level && String(item.level) !== level) return false;
    if (semester && item.semester !== semester) return false;
    if (contentType && item.contentType !== contentType) return false;
    if (search) {
      const hay =
        `${item.title} ${item.courseCode} ${item.courseTitle} ${item.uploaderName} ${item.session}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

async function handleRemoveFromDashboard(item) {
  const res = await apiRequest(`/api/saved/${encodeURIComponent(item.id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    showStudentSavedFeedback(
      res.data?.error || 'Could not remove material from your dashboard.',
      true,
    );
    return;
  }
  showStudentSavedFeedback(
    `Removed "${item.title}" from your dashboard. The course file remains available in Materials.`,
  );
  await refreshAllDashboardData();
}

function renderStudentSavedSection() {
  const container = document.getElementById('student-saved-content');
  const captionEl = document.getElementById('student-saved-caption');
  const gridBtn = document.getElementById('saved-view-grid-btn');
  const listBtn = document.getElementById('saved-view-list-btn');
  if (!container) return;

  gridBtn?.classList.toggle('is-active', studentViewMode === 'grid');
  listBtn?.classList.toggle('is-active', studentViewMode === 'list');

  clearChildren(container);

  const filtered = getFilteredStudentSaved();

  if (captionEl) {
    captionEl.textContent = `${studentSavedItems.length} saved study file${studentSavedItems.length === 1 ? '' : 's'}. Removing a file from your dashboard only unbookmarks it for your account.`;
  }

  if (studentSavedItems.length === 0) {
    container.appendChild(
      el('div', { className: 'empty-state' }, [
        el('div', {
          text: 'You have not saved any materials to your dashboard yet.',
        }),
        el('div', { style: 'margin-top: 12px;' }, [
          el('a', {
            href: '/materials.html',
            className: 'btn btn-primary btn-sm',
            text: 'Browse Materials',
          }),
        ]),
      ]),
    );
    return;
  }

  if (filtered.length === 0) {
    container.appendChild(
      el('div', {
        className: 'empty-state',
        text: 'No saved materials match your current search or filters.',
      }),
    );
    return;
  }

  if (studentViewMode === 'grid') {
    const grid = el(
      'div',
      { className: 'saved-grid' },
      filtered.map((item) =>
        el('article', { className: 'saved-card' }, [
          el('div', {}, [
            el('div', {
              className: 'saved-card-kicker mono',
              text: `${item.courseCode} · ${item.level}L · ${item.semester} Semester`,
            }),
            el('h3', { className: 'saved-card-title', text: item.title }),
            el('div', {
              className: 'saved-card-meta',
              text: `${contentTypeLabel(item.contentType)} · ${item.session}`,
            }),
            el('div', {
              className: 'cell-meta',
              text: `${item.fileName} · ${formatBytes(item.fileSizeBytes)}`,
            }),
          ]),
          el('div', { className: 'saved-card-actions' }, [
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
              className: 'btn btn-sm btn-danger',
              text: 'Remove from Dashboard',
              onClick: () => handleRemoveFromDashboard(item),
            }),
          ]),
        ]),
      ),
    );
    container.appendChild(grid);
    return;
  }

  const tableWrap = el('div', { className: 'table-wrap' }, [
    el('table', { className: 'data-table' }, [
      el('thead', {}, [
        el('tr', {}, [
          el('th', { text: 'Title & File' }),
          el('th', { text: 'Course' }),
          el('th', { text: 'Level' }),
          el('th', { text: 'Semester / Session' }),
          el('th', { text: 'Content Type' }),
          el('th', { className: 'num-col', text: 'Actions' }),
        ]),
      ]),
      el(
        'tbody',
        {},
        filtered.map((item) =>
          el('tr', {}, [
            el('td', {}, [
              el('div', { className: 'cell-title', text: item.title }),
              el('div', {
                className: 'cell-meta',
                text: `${item.fileName} · ${formatBytes(item.fileSizeBytes)}`,
              }),
            ]),
            el('td', {}, [
              el('div', { className: 'mono cell-title', text: item.courseCode }),
              el('div', { className: 'cell-meta', text: item.courseTitle }),
            ]),
            el('td', { className: 'mono', text: `${item.level}L` }),
            el('td', {}, [
              el('div', { text: `${item.semester} Semester` }),
              el('div', { className: 'cell-meta mono', text: item.session }),
            ]),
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
                  className: 'btn btn-sm btn-danger',
                  text: 'Remove from Dashboard',
                  onClick: () => handleRemoveFromDashboard(item),
                }),
              ]),
            ]),
          ]),
        ),
      ),
    ]),
  ]);

  container.appendChild(tableWrap);
}

function renderPermissionMatrix(activeRole) {
  const tbody = document.getElementById('permission-matrix-body');
  if (!tbody) return;
  clearChildren(tbody);

  const rows = [
    {
      contentType: 'Lecture Notes & Slides',
      student: { text: 'View, Download, Save', cls: 'state-ok' },
      lecturer: { text: 'View All; Manage Own Courses', cls: 'state-ok' },
      admin: { text: 'Full Management (All Courses)', cls: 'state-ok' },
    },
    {
      contentType: 'Past Questions (Approved)',
      student: { text: 'View, Download, Save', cls: 'state-ok' },
      lecturer: { text: 'View All; Approve & Manage Own', cls: 'state-ok' },
      admin: { text: 'Approve, Edit, Delete', cls: 'state-ok' },
    },
    {
      contentType: 'Past Questions (Pending / Rejected)',
      student: { text: 'Blocked (403 Forbidden)', cls: 'state-danger' },
      lecturer: { text: 'Upload, Approve & Manage Own', cls: 'state-warn' },
      admin: { text: 'Moderate & Approve', cls: 'state-ok' },
    },
    {
      contentType: 'Marking Schemes',
      student: { text: 'No Access (403 Forbidden)', cls: 'state-danger' },
      lecturer: { text: 'Upload & Manage (Own Courses Only)', cls: 'state-ok' },
      admin: { text: 'View-Only Audit (No Edits)', cls: 'state-warn' },
    },
    {
      contentType: 'Results',
      student: { text: 'No Access (403 Forbidden)', cls: 'state-danger' },
      lecturer: { text: 'Upload & Manage (Own Courses Only)', cls: 'state-ok' },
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

function buildLecturerUploadsQuery() {
  const params = new URLSearchParams({ scope: 'mine' });
  const search = document.getElementById('lec-filter-search')?.value.trim();
  const level = document.getElementById('lec-filter-level')?.value;
  const semester = document.getElementById('lec-filter-semester')?.value;
  const contentType = document.getElementById('lec-filter-type')?.value;
  const status = document.getElementById('lec-filter-status')?.value;

  if (search) params.set('search', search);
  if (level) params.set('level', level);
  if (semester) params.set('semester', semester);
  if (contentType) params.set('contentType', contentType);
  if (status) params.set('approvalStatus', status);
  return params.toString();
}

async function loadLecturerUploads() {
  if (!activeSession || activeSession.user.role !== 'lecturer') return;

  const tbody = document.getElementById('lecturer-uploads-body');
  const countEl = document.getElementById('lecturer-uploads-count');
  if (!tbody) return;

  const res = await apiRequest(`/api/materials?${buildLecturerUploadsQuery()}`);
  if (!res.ok || !res.data) return;

  const uploads = res.data.materials || [];
  clearChildren(tbody);

  if (countEl) {
    countEl.textContent = `Showing ${uploads.length} uploaded record${uploads.length === 1 ? '' : 's'} from your account.`;
  }

  if (uploads.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '7',
          className: 'empty-state',
          text: 'No uploaded materials match your filters. Use Upload Material to add notes, past questions, marking schemes, or results.',
        }),
      ]),
    );
    return;
  }

  for (const item of uploads) {
    const actions = [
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
    ];

    if (item.canManage) {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: 'Edit',
          onClick: () =>
            openEditMaterialModal(item, cachedCourses, activeSession.user, async () => {
              showLecturerFeedback(`Updated "${item.title}" (${item.courseCode}).`);
              await refreshAllDashboardData();
            }),
        }),
      );

      if (item.contentType === 'past_questions' && item.approvalStatus !== 'approved') {
        actions.push(
          el('button', {
            type: 'button',
            className: 'btn btn-sm btn-primary',
            text: 'Approve',
            onClick: async () => {
              const patchRes = await apiRequest(
                `/api/materials/${encodeURIComponent(item.id)}`,
                {
                  method: 'PATCH',
                  body: { approvalStatus: 'approved' },
                },
              );
              if (patchRes.ok) {
                showLecturerFeedback(
                  `Approved past question "${item.title}" (${item.courseCode}). Students can now access it.`,
                );
                await refreshAllDashboardData();
              } else {
                showLecturerFeedback(
                  patchRes.data?.error || 'Could not approve past question.',
                  true,
                );
              }
            },
          }),
        );
      }

      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-danger',
          text: 'Delete',
          onClick: () =>
            openDeleteConfirmModal(item, async () => {
              showLecturerFeedback(`Deleted "${item.title}" (${item.courseCode}).`);
              await refreshAllDashboardData();
            }),
        }),
      );
    }

    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [
          el('div', { className: 'cell-title', text: item.title }),
          el('div', {
            className: 'cell-meta',
            text: `${item.fileName} · ${formatBytes(item.fileSizeBytes)}`,
          }),
        ]),
        el('td', {}, [
          el('div', { className: 'mono cell-title', text: item.courseCode }),
          el('div', { className: 'cell-meta', text: item.courseTitle }),
        ]),
        el('td', { className: 'mono', text: `${item.level}L` }),
        el('td', {}, [
          el('div', { text: `${item.semester} Semester` }),
          el('div', { className: 'cell-meta mono', text: item.session }),
        ]),
        el('td', { text: contentTypeLabel(item.contentType) }),
        el('td', {
          className: approvalStateClass(item.approvalStatus),
          text: approvalLabel(item.approvalStatus),
        }),
        el('td', {}, [el('div', { className: 'action-row' }, actions)]),
      ]),
    );
  }
}

async function loadLecturerPendingPastQuestions() {
  if (!activeSession || activeSession.user.role !== 'lecturer') return;

  const tbody = document.getElementById('lecturer-pending-pq-body');
  if (!tbody) return;

  const res = await apiRequest(
    '/api/materials?contentType=past_questions&approvalStatus=pending',
  );
  if (!res.ok || !res.data) return;

  const pending = (res.data.materials || []).filter((item) => item.canManage);
  clearChildren(tbody);

  if (pending.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '6',
          className: 'empty-state',
          text: 'No pending past questions awaiting approval in your courses.',
        }),
      ]),
    );
    return;
  }

  for (const item of pending) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [
          el('div', { className: 'cell-title', text: item.title }),
          el('div', {
            className: 'cell-meta',
            text: `${item.uploaderName} · ${item.uploadDate}`,
          }),
        ]),
        el('td', { className: 'mono cell-title', text: item.courseCode }),
        el('td', { className: 'mono', text: `${item.level}L` }),
        el('td', {}, [
          el('div', { text: `${item.semester} Semester` }),
          el('div', { className: 'cell-meta mono', text: item.session }),
        ]),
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
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-primary',
              text: 'Approve',
              onClick: async () => {
                const patchRes = await apiRequest(
                  `/api/materials/${encodeURIComponent(item.id)}`,
                  {
                    method: 'PATCH',
                    body: { approvalStatus: 'approved' },
                  },
                );
                if (patchRes.ok) {
                  showLecturerFeedback(
                    `Approved past question "${item.title}" (${item.courseCode}).`,
                  );
                  await refreshAllDashboardData();
                }
              },
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-danger',
              text: 'Reject',
              onClick: async () => {
                const patchRes = await apiRequest(
                  `/api/materials/${encodeURIComponent(item.id)}`,
                  {
                    method: 'PATCH',
                    body: { approvalStatus: 'rejected' },
                  },
                );
                if (patchRes.ok) {
                  showLecturerFeedback(
                    `Marked past question "${item.title}" (${item.courseCode}) as Rejected.`,
                  );
                  await refreshAllDashboardData();
                }
              },
            }),
          ]),
        ]),
      ]),
    );
  }
}

async function refreshAllDashboardData() {
  if (!activeSession) return;
  const { user } = activeSession;

  const requests = [
    apiRequest('/api/materials'),
    apiRequest('/api/courses'),
  ];
  if (user.role === 'student') {
    requests.push(apiRequest('/api/saved'));
  }

  const [materialsRes, coursesRes, savedRes] = await Promise.all(requests);
  cachedCourses = coursesRes.data?.courses || [];

  if (user.role === 'student') {
    studentSavedItems = savedRes?.ok ? savedRes.data?.saved || [] : [];
    renderStudentSavedSection();
  }

  if (materialsRes.ok && materialsRes.data) {
    renderKpis(user, materialsRes.data.counts, cachedCourses);
    if (user.role !== 'student') {
      renderRecentMaterials(materialsRes.data.materials || []);
    }
  }

  if (user.role === 'lecturer') {
    await Promise.all([loadLecturerUploads(), loadLecturerPendingPastQuestions()]);
  }
}

async function initDashboard() {
  activeSession = await initAppShell({
    activeNav: 'dashboard',
    breadcrumbText: 'Dashboard',
  });
  if (!activeSession) return;

  const { user, capabilities } = activeSession;

  const titleEl = document.getElementById('dashboard-heading');
  const subtitleEl = document.getElementById('dashboard-subheading');
  const scopeNoticeEl = document.getElementById('role-scope-notice');

  if (titleEl) {
    titleEl.textContent =
      user.role === 'student'
        ? 'Student Dashboard'
        : user.role === 'lecturer'
          ? 'Lecturer Dashboard'
          : `${roleLabel(user.role)} Workspace`;
  }
  if (subtitleEl) {
    subtitleEl.textContent =
      user.role === 'student'
        ? 'Access your saved lecture notes and approved past questions in grid or list view, or browse repository courses.'
        : user.role === 'lecturer'
          ? 'Upload and manage materials for your taught ECE courses, review pending past questions, and inspect repository permissions.'
          : 'Sample academic records and live server-enforced permission matrix across 100L–500L ECE courses.';
  }
  if (scopeNoticeEl) {
    scopeNoticeEl.textContent =
      user.role === 'student'
        ? capabilities.summary
        : `Active Policy (${roleLabel(user.role)}): ${capabilities.summary}`;
  }

  const uploadBtn = document.getElementById('dashboard-upload-btn');
  if (uploadBtn) {
    if (user.role === 'lecturer' || user.role === 'admin') {
      uploadBtn.hidden = false;
      uploadBtn.addEventListener('click', () => {
        openUploadMaterialModal(cachedCourses, user, async (uploaded) => {
          showLecturerFeedback(
            `Uploaded "${uploaded.title}" to ${uploaded.courseCode} (${approvalLabel(uploaded.approvalStatus)}).`,
          );
          await refreshAllDashboardData();
        });
      });
    } else {
      uploadBtn.remove();
    }
  }

  const studentSavedSection = document.getElementById('student-saved-section');
  const matrixSection = document.getElementById('permission-matrix-section');
  const recentSection = document.getElementById('recent-materials-section');

  if (user.role === 'student') {
    if (studentSavedSection) studentSavedSection.hidden = false;
    matrixSection?.remove();
    recentSection?.remove();

    const gridBtn = document.getElementById('saved-view-grid-btn');
    const listBtn = document.getElementById('saved-view-list-btn');

    gridBtn?.addEventListener('click', () => {
      studentViewMode = 'grid';
      localStorage.setItem(STUDENT_VIEW_KEY, 'grid');
      renderStudentSavedSection();
    });
    listBtn?.addEventListener('click', () => {
      studentViewMode = 'list';
      localStorage.setItem(STUDENT_VIEW_KEY, 'list');
      renderStudentSavedSection();
    });

    const searchInput = document.getElementById('saved-filter-search');
    const levelSelect = document.getElementById('saved-filter-level');
    const semesterSelect = document.getElementById('saved-filter-semester');
    const typeSelect = document.getElementById('saved-filter-type');
    const resetBtn = document.getElementById('saved-filter-reset');

    const triggerFilter = () => renderStudentSavedSection();
    searchInput?.addEventListener('input', triggerFilter);
    levelSelect?.addEventListener('change', triggerFilter);
    semesterSelect?.addEventListener('change', triggerFilter);
    typeSelect?.addEventListener('change', triggerFilter);
    resetBtn?.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (levelSelect) levelSelect.value = '';
      if (semesterSelect) semesterSelect.value = '';
      if (typeSelect) typeSelect.value = '';
      renderStudentSavedSection();
    });
  } else {
    studentSavedSection?.remove();
    if (matrixSection) matrixSection.hidden = false;
    if (recentSection) recentSection.hidden = false;
    renderPermissionMatrix(user.role);
  }

  const lecUploadsSection = document.getElementById('lecturer-uploads-section');
  const lecPendingSection = document.getElementById('lecturer-pending-pq-section');

  if (user.role === 'lecturer') {
    if (lecUploadsSection) lecUploadsSection.hidden = false;
    if (lecPendingSection) lecPendingSection.hidden = false;

    const searchInput = document.getElementById('lec-filter-search');
    const levelSelect = document.getElementById('lec-filter-level');
    const semesterSelect = document.getElementById('lec-filter-semester');
    const typeSelect = document.getElementById('lec-filter-type');
    const statusSelect = document.getElementById('lec-filter-status');
    const resetBtn = document.getElementById('lec-filter-reset');

    const triggerReload = () => {
      loadLecturerUploads();
    };

    searchInput?.addEventListener('input', triggerReload);
    levelSelect?.addEventListener('change', triggerReload);
    semesterSelect?.addEventListener('change', triggerReload);
    typeSelect?.addEventListener('change', triggerReload);
    statusSelect?.addEventListener('change', triggerReload);
    resetBtn?.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      if (levelSelect) levelSelect.value = '';
      if (semesterSelect) semesterSelect.value = '';
      if (typeSelect) typeSelect.value = '';
      if (statusSelect) statusSelect.value = '';
      loadLecturerUploads();
    });
  } else {
    lecUploadsSection?.remove();
    lecPendingSection?.remove();
  }

  await refreshAllDashboardData();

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
