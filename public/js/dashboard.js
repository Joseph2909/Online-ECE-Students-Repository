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
let cachedLecturers = [];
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

function showAdminFeedback(message, isError = false) {
  const box = document.getElementById('admin-feedback');
  if (!box) return;
  box.hidden = false;
  box.className = `notice ${isError ? 'notice-error' : 'notice-ok'}`;
  box.textContent = message;
}

function openMaterialPreview(item) {
  openPreviewModal(item);
  if (
    activeSession?.user?.role === 'admin' &&
    (item.contentType === 'marking_schemes' || item.contentType === 'results')
  ) {
    setTimeout(() => {
      loadAdminAuditLogs();
    }, 350);
  }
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
    const pendingLecturersCount = cachedLecturers.filter(
      (lec) => lec.accountStatus === 'pending',
    ).length;

    cells = [
      {
        label: 'Pending Lecturer Requests',
        value: pendingLecturersCount,
        note: 'Awaiting admin decision',
      },
      {
        label: 'Total Lecturer Accounts',
        value: cachedLecturers.length,
        note: 'Active, pending, and declined',
      },
      {
        label: 'Lecture Notes & Past Questions',
        value: (counts.lectureNotes ?? 0) + (counts.pastQuestions ?? 0),
        note: `${counts.lectureNotes ?? 0} notes · ${counts.pastQuestions ?? 0} past questions`,
      },
      {
        label: 'Marking Schemes & Results',
        value: (counts.markingSchemes ?? 0) + (counts.results ?? 0),
        note: 'View-only audit scope (no download)',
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

function renderRecentMaterials(materials, user) {
  const tbody = document.getElementById('recent-materials-body');
  if (!tbody) return;
  clearChildren(tbody);

  const isAdmin = user?.role === 'admin';
  const previewSlice = isAdmin ? materials.slice(0, 12) : materials.slice(0, 6);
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
    const actions = [
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: 'View',
        onClick: () => openMaterialPreview(item),
      }),
    ];

    if (item.canDownload !== false) {
      actions.push(
        el('a', {
          href: `/api/materials/${encodeURIComponent(item.id)}/download`,
          className: 'btn btn-sm',
          text: 'Download',
        }),
      );
    }

    if (isAdmin) {
      if (item.canManage) {
        if (item.approvalStatus !== 'approved') {
          actions.push(
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-primary',
              text: 'Approve',
              onClick: async () => {
                const res = await apiRequest(
                  `/api/materials/${encodeURIComponent(item.id)}`,
                  {
                    method: 'PATCH',
                    body: { approvalStatus: 'approved' },
                  },
                );
                if (res.ok) {
                  showAdminFeedback(`Approved "${item.title}" (${item.courseCode}).`);
                  await refreshAllDashboardData();
                } else {
                  showAdminFeedback(
                    res.data?.error || 'Could not approve material.',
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
            className: 'btn btn-sm',
            text: item.isHidden ? 'Unhide' : 'Hide',
            onClick: async () => {
              const nextHidden = !item.isHidden;
              const res = await apiRequest(
                `/api/materials/${encodeURIComponent(item.id)}`,
                {
                  method: 'PATCH',
                  body: { isHidden: nextHidden },
                },
              );
              if (res.ok) {
                showAdminFeedback(
                  nextHidden
                    ? `Hidden "${item.title}" from student view.`
                    : `Restored "${item.title}" visibility for students.`,
                );
                await refreshAllDashboardData();
              } else {
                showAdminFeedback(
                  res.data?.error || 'Could not update material visibility.',
                  true,
                );
              }
            },
          }),
        );

        actions.push(
          el('button', {
            type: 'button',
            className: 'btn btn-sm btn-danger',
            text: 'Delete',
            onClick: () =>
              openDeleteConfirmModal(item, async () => {
                showAdminFeedback(`Deleted "${item.title}" (${item.courseCode}).`);
                await refreshAllDashboardData();
              }),
          }),
        );
      } else {
        actions.push(el('span', { className: 'cell-meta', text: 'View-only' }));
      }
    }

    const statusChildren = [
      el('span', {
        className: approvalStateClass(item.approvalStatus),
        text: approvalLabel(item.approvalStatus),
      }),
    ];
    if (item.isHidden) {
      statusChildren.push(
        el('div', { className: 'cell-meta state-warn', text: 'Hidden' }),
      );
    }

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
        el('td', {}, statusChildren),
        el('td', {}, [el('div', { className: 'action-row' }, actions)]),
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
  } else if (user.role === 'admin') {
    requests.push(apiRequest('/api/admin/lecturers'));
  }

  const [materialsRes, coursesRes, extraRes] = await Promise.all(requests);
  cachedCourses = coursesRes.data?.courses || [];

  if (user.role === 'student') {
    studentSavedItems = extraRes?.ok ? extraRes.data?.saved || [] : [];
    renderStudentSavedSection();
  } else if (user.role === 'admin') {
    cachedLecturers = extraRes?.ok ? extraRes.data?.lecturers || [] : [];
    renderAdminPendingLecturers(cachedLecturers);
    renderAdminAllLecturers(cachedLecturers);
  }

  if (materialsRes.ok && materialsRes.data) {
    renderKpis(user, materialsRes.data.counts, cachedCourses);
    if (user.role !== 'student') {
      renderRecentMaterials(materialsRes.data.materials || [], user);
    }
  }

  if (user.role === 'lecturer') {
    await Promise.all([loadLecturerUploads(), loadLecturerPendingPastQuestions()]);
  } else if (user.role === 'admin') {
    await loadAdminAuditLogs();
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
          : 'Administrator Dashboard';
  }
  if (subtitleEl) {
    subtitleEl.textContent =
      user.role === 'student'
        ? 'Access your saved lecture notes and approved past questions in grid or list view, or browse repository courses.'
        : user.role === 'lecturer'
          ? 'Upload and manage materials for your taught ECE courses, review pending past questions, and inspect repository permissions.'
          : 'Approve lecturer registrations, inspect lecturer uploads, manage lecture notes and past questions, audit marking schemes and results view-only, and monitor repository activity.';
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
          const msg = `Uploaded "${uploaded.title}" to ${uploaded.courseCode} (${approvalLabel(uploaded.approvalStatus)}).`;
          if (user.role === 'admin') {
            showAdminFeedback(msg);
          } else {
            showLecturerFeedback(msg);
          }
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
    if (user.role === 'admin') {
      const recentTitleEl = document.getElementById('recent-title');
      const recentCaptionEl = document.getElementById('recent-caption');
      if (recentTitleEl) {
        recentTitleEl.textContent = 'Repository Materials Moderation & Audit';
      }
      if (recentCaptionEl) {
        recentCaptionEl.textContent =
          'Approve, hide, or delete lecture notes and past questions. Marking schemes and results are strictly view-only for administrators.';
      }
    }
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

  const adminPendingSection = document.getElementById('admin-pending-lecturers-section');
  const adminLecturersSection = document.getElementById('admin-lecturers-section');
  const adminAuditSection = document.getElementById('admin-audit-log-section');

  if (user.role === 'admin') {
    if (adminPendingSection) adminPendingSection.hidden = false;
    if (adminLecturersSection) adminLecturersSection.hidden = false;
    if (adminAuditSection) adminAuditSection.hidden = false;

    const auditCategoryEl = document.getElementById('audit-filter-category');
    const auditSearchEl = document.getElementById('audit-filter-search');
    const auditRefreshBtn = document.getElementById('audit-refresh-btn');

    auditCategoryEl?.addEventListener('change', loadAdminAuditLogs);
    auditSearchEl?.addEventListener('input', loadAdminAuditLogs);
    auditRefreshBtn?.addEventListener('click', loadAdminAuditLogs);
  } else {
    adminPendingSection?.remove();
    adminLecturersSection?.remove();
    adminAuditSection?.remove();
  }

  await refreshAllDashboardData();
}

async function handleLecturerDecision(lec, accountStatus) {
  const body =
    accountStatus === 'approved'
      ? { accountStatus: 'approved' }
      : {
          accountStatus: 'rejected',
          rejectionReason:
            'Your lecturer account application was declined by the department administrator.',
        };

  const patchRes = await apiRequest(
    `/api/admin/lecturers/${encodeURIComponent(lec.id)}`,
    {
      method: 'PATCH',
      body,
    },
  );
  if (patchRes.ok) {
    showAdminFeedback(
      accountStatus === 'approved'
        ? `Approved lecturer account for ${lec.fullName} (${lec.email}).`
        : `Declined lecturer account for ${lec.fullName} (${lec.email}).`,
    );
    await refreshAllDashboardData();
  } else {
    showAdminFeedback(
      patchRes.data?.error || 'Could not update lecturer account status.',
      true,
    );
  }
}

function renderAdminPendingLecturers(lecturers) {
  const tbody = document.getElementById('admin-pending-lecturers-body');
  const caption = document.getElementById('admin-pending-caption');
  if (!tbody) return;
  clearChildren(tbody);

  const pending = lecturers.filter((lec) => lec.accountStatus === 'pending');
  if (caption) {
    caption.textContent =
      pending.length === 0
        ? 'No pending lecturer account requests at the moment.'
        : `${pending.length} lecturer registration${pending.length === 1 ? '' : 's'} awaiting approval.`;
  }

  if (pending.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '5',
          className: 'empty-state',
          text: 'No pending lecturer requests.',
        }),
      ]),
    );
    return;
  }

  for (const lec of pending) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [
          el('div', { className: 'cell-title', text: lec.fullName }),
          el('div', { className: 'cell-meta mono', text: lec.identifier }),
        ]),
        el('td', { className: 'mono', text: lec.email }),
        el('td', {
          className: 'mono',
          text: lec.assignedCourses?.length ? lec.assignedCourses.join(', ') : 'None selected',
        }),
        el('td', {
          className: approvalStateClass(lec.accountStatus),
          text: approvalLabel(lec.accountStatus),
        }),
        el('td', {}, [
          el('div', { className: 'action-row' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-primary',
              text: 'Approve',
              onClick: () => handleLecturerDecision(lec, 'approved'),
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-sm btn-danger',
              text: 'Reject',
              onClick: () => handleLecturerDecision(lec, 'rejected'),
            }),
          ]),
        ]),
      ]),
    );
  }
}

function renderAdminAllLecturers(lecturers) {
  const tbody = document.getElementById('admin-lecturers-body');
  if (!tbody) return;
  clearChildren(tbody);

  if (lecturers.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '6',
          className: 'empty-state',
          text: 'No lecturer accounts found.',
        }),
      ]),
    );
    return;
  }

  for (const lec of lecturers) {
    const actions = [
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: 'View Uploads',
        onClick: () => openLecturerUploadsModal(lec),
      }),
    ];

    if (lec.accountStatus !== 'approved') {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: 'Approve',
          onClick: () => handleLecturerDecision(lec, 'approved'),
        }),
      );
    }
    if (lec.accountStatus !== 'rejected') {
      actions.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: 'Reject',
          onClick: () => handleLecturerDecision(lec, 'rejected'),
        }),
      );
    }

    actions.push(
      el('button', {
        type: 'button',
        className: 'btn btn-sm btn-danger',
        text: 'Delete',
        onClick: () => openDeleteLecturerModal(lec),
      }),
    );

    tbody.appendChild(
      el('tr', {}, [
        el('td', {}, [
          el('div', { className: 'cell-title', text: lec.fullName }),
          el('div', { className: 'cell-meta mono', text: lec.identifier }),
        ]),
        el('td', { className: 'mono', text: lec.email }),
        el('td', {
          className: approvalStateClass(lec.accountStatus),
          text: approvalLabel(lec.accountStatus),
        }),
        el('td', {
          className: 'mono',
          text: lec.assignedCourses?.length ? lec.assignedCourses.join(', ') : 'None',
        }),
        el('td', {
          className: 'num-col mono',
          text: String(lec.uploadCount ?? 0),
        }),
        el('td', {}, [el('div', { className: 'action-row' }, actions)]),
      ]),
    );
  }
}

async function openLecturerUploadsModal(lecturer) {
  document.getElementById('admin-lecturer-uploads-modal')?.remove();

  const overlay = el('div', {
    id: 'admin-lecturer-uploads-modal',
    className: 'modal-overlay is-open',
    role: 'dialog',
    'aria-modal': 'true',
  });

  const subtitle = el('p', {
    className: 'section-caption',
    text: `${lecturer.email} · ${lecturer.assignedCourses?.length ? lecturer.assignedCourses.join(', ') : 'No courses selected'}`,
  });
  const feedbackBox = el('div', {
    className: 'notice',
    hidden: true,
    style: 'margin-bottom: 12px;',
  });
  const tbody = el('tbody', {}, [
    el('tr', {}, [
      el('td', { colSpan: '6', className: 'empty-state', text: 'Loading lecturer uploads...' }),
    ]),
  ]);

  const closeModal = () => overlay.remove();

  const renderUploads = (uploads) => {
    clearChildren(tbody);
    if (uploads.length === 0) {
      tbody.appendChild(
        el('tr', {}, [
          el('td', {
            colSpan: '6',
            className: 'empty-state',
            text: 'This lecturer has not uploaded any files yet.',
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
          onClick: () => openMaterialPreview(item),
        }),
      ];

      if (item.canDownload !== false) {
        actions.push(
          el('a', {
            href: `/api/materials/${encodeURIComponent(item.id)}/download`,
            className: 'btn btn-sm',
            text: 'Download',
          }),
        );
      }

      if (item.canManage) {
        actions.push(
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: item.isHidden ? 'Unhide' : 'Hide',
            onClick: async () => {
              const nextHidden = !item.isHidden;
              const patchRes = await apiRequest(
                `/api/materials/${encodeURIComponent(item.id)}`,
                {
                  method: 'PATCH',
                  body: { isHidden: nextHidden },
                },
              );
              if (patchRes.ok) {
                feedbackBox.hidden = false;
                feedbackBox.className = 'notice notice-ok';
                feedbackBox.textContent = nextHidden
                  ? `Hidden "${item.title}" from student access.`
                  : `Restored "${item.title}" visibility.`;
                await Promise.all([loadModalUploads(), refreshAllDashboardData()]);
              }
            },
          }),
        );
        actions.push(
          el('button', {
            type: 'button',
            className: 'btn btn-sm btn-danger',
            text: 'Delete',
            onClick: () =>
              openDeleteConfirmModal(item, async () => {
                feedbackBox.hidden = false;
                feedbackBox.className = 'notice notice-ok';
                feedbackBox.textContent = `Deleted "${item.title}".`;
                await Promise.all([loadModalUploads(), refreshAllDashboardData()]);
              }),
          }),
        );
      } else {
        actions.push(el('span', { className: 'cell-meta', text: 'View-only' }));
      }

      const statusChildren = [
        el('span', {
          className: approvalStateClass(item.approvalStatus),
          text: approvalLabel(item.approvalStatus),
        }),
      ];
      if (item.isHidden) {
        statusChildren.push(
          el('div', { className: 'cell-meta state-warn', text: 'Hidden' }),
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
          el('td', { className: 'mono', text: item.courseCode }),
          el('td', { className: 'mono', text: `${item.level}L` }),
          el('td', { text: contentTypeLabel(item.contentType) }),
          el('td', {}, statusChildren),
          el('td', {}, [el('div', { className: 'action-row' }, actions)]),
        ]),
      );
    }
  };

  const loadModalUploads = async () => {
    const res = await apiRequest(
      `/api/materials?uploaderId=${encodeURIComponent(lecturer.id)}`,
    );
    if (res.ok && res.data) {
      renderUploads(res.data.materials || []);
    } else {
      clearChildren(tbody);
      tbody.appendChild(
        el('tr', {}, [
          el('td', {
            colSpan: '6',
            className: 'empty-state',
            text: res.data?.error || 'Could not load uploads.',
          }),
        ]),
      );
    }
  };

  const dialog = el('div', { className: 'modal-dialog' }, [
    el('div', { className: 'modal-header' }, [
      el('div', {}, [
        el('h3', { className: 'section-title', text: `Uploads by ${lecturer.fullName}` }),
        subtitle,
      ]),
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: 'Close',
        onClick: closeModal,
      }),
    ]),
    el('div', { className: 'modal-body-padded', style: 'flex: 1;' }, [
      feedbackBox,
      el('div', { className: 'table-wrap' }, [
        el('table', { className: 'data-table' }, [
          el('thead', {}, [
            el('tr', {}, [
              el('th', { text: 'Title & File' }),
              el('th', { text: 'Course' }),
              el('th', { text: 'Level' }),
              el('th', { text: 'Content Type' }),
              el('th', { text: 'Status' }),
              el('th', { className: 'num-col', text: 'Actions' }),
            ]),
          ]),
          tbody,
        ]),
      ]),
    ]),
  ]);

  overlay.appendChild(dialog);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });
  document.body.appendChild(overlay);

  await loadModalUploads();
}

function openDeleteLecturerModal(lecturer) {
  document.getElementById('delete-lecturer-modal')?.remove();

  const overlay = el('div', {
    id: 'delete-lecturer-modal',
    className: 'modal-overlay is-open',
    role: 'dialog',
    'aria-modal': 'true',
  });

  const errorBox = el('div', { className: 'notice notice-error', hidden: true });
  const closeModal = () => overlay.remove();
  const confirmBtn = el('button', {
    type: 'button',
    className: 'btn btn-sm btn-danger',
    text: 'Delete Lecturer Account',
  });

  confirmBtn.addEventListener('click', async () => {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Deleting...';
    const res = await apiRequest(
      `/api/admin/lecturers/${encodeURIComponent(lecturer.id)}`,
      { method: 'DELETE' },
    );
    if (!res.ok) {
      errorBox.hidden = false;
      errorBox.textContent = res.data?.error || 'Could not delete lecturer account.';
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete Lecturer Account';
      return;
    }

    closeModal();
    showAdminFeedback(
      `Deleted lecturer account "${lecturer.fullName}". Access has been blocked immediately and ${res.data?.relabelledFiles ?? lecturer.uploadCount ?? 0} uploaded file(s) are preserved as "former lecturer".`,
    );
    await refreshAllDashboardData();
  });

  const uploadCount = lecturer.uploadCount ?? 0;

  const dialog = el('div', { className: 'modal-dialog modal-dialog-confirm' }, [
    el('div', { className: 'modal-header' }, [
      el('h3', { className: 'section-title', text: 'Delete Lecturer Account' }),
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: 'Cancel',
        onClick: closeModal,
      }),
    ]),
    el('div', { className: 'modal-body-padded form-stack' }, [
      errorBox,
      el('p', {
        text: `Remove "${lecturer.fullName}" (${lecturer.email}) from the repository?`,
      }),
      el('p', {
        className: 'section-caption',
        text: `This blocks account login and invalidates active sessions immediately. All ${uploadCount} uploaded file${uploadCount === 1 ? '' : 's'} remain in the repository labelled "former lecturer".`,
      }),
    ]),
    el('div', { className: 'modal-footer' }, [
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: 'Keep Account',
        onClick: closeModal,
      }),
      confirmBtn,
    ]),
  ]);

  overlay.appendChild(dialog);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });
  document.body.appendChild(overlay);
}

function auditActionMeta(action) {
  const map = {
    lecturer_approved: { label: 'Lecturer Approved', cls: 'state-ok' },
    lecturer_rejected: { label: 'Lecturer Rejected', cls: 'state-warn' },
    lecturer_deleted: { label: 'Lecturer Deleted', cls: 'state-danger' },
    material_approved: { label: 'Material Approved', cls: 'state-ok' },
    material_rejected: { label: 'Material Rejected', cls: 'state-warn' },
    material_hidden: { label: 'Material Hidden', cls: 'state-warn' },
    material_unhidden: { label: 'Material Restored', cls: 'state-ok' },
    material_deleted: { label: 'Material Deleted', cls: 'state-danger' },
    marking_scheme_viewed: { label: 'Marking Scheme Viewed', cls: 'state-warn' },
    marking_scheme_downloaded: { label: 'Marking Scheme Downloaded', cls: 'state-warn' },
    marking_scheme_metadata_read: { label: 'Marking Scheme Metadata Read', cls: '' },
    marking_scheme_uploaded: { label: 'Marking Scheme Uploaded', cls: 'state-ok' },
    marking_scheme_updated: { label: 'Marking Scheme Updated', cls: '' },
    marking_scheme_deleted: { label: 'Marking Scheme Deleted', cls: 'state-danger' },
    results_viewed: { label: 'Results Viewed', cls: 'state-warn' },
    results_downloaded: { label: 'Results Downloaded', cls: 'state-warn' },
    results_metadata_read: { label: 'Results Metadata Read', cls: '' },
    results_uploaded: { label: 'Results Uploaded', cls: 'state-ok' },
    results_updated: { label: 'Results Updated', cls: '' },
    results_deleted: { label: 'Results Deleted', cls: 'state-danger' },
    restricted_access_denied: { label: 'Restricted Access Blocked', cls: 'state-danger' },
  };
  return map[action] || { label: action, cls: '' };
}

function formatAuditTimestamp(isoString) {
  if (!isoString) return '—';
  return String(isoString).slice(0, 19).replace('T', ' ');
}

async function loadAdminAuditLogs() {
  if (!activeSession || activeSession.user.role !== 'admin') return;

  const tbody = document.getElementById('admin-audit-log-body');
  if (!tbody) return;

  const params = new URLSearchParams();
  const category = document.getElementById('audit-filter-category')?.value;
  const search = document.getElementById('audit-filter-search')?.value.trim();
  if (category) params.set('category', category);
  if (search) params.set('search', search);

  const qs = params.toString();
  const res = await apiRequest(qs ? `/api/admin/audit-logs?${qs}` : '/api/admin/audit-logs');
  clearChildren(tbody);

  if (!res.ok || !res.data) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '5',
          className: 'empty-state',
          text: res.data?.error || 'Could not load activity log.',
        }),
      ]),
    );
    return;
  }

  const events = res.data.events || [];
  if (events.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '5',
          className: 'empty-state',
          text: 'No activity events match the current filter.',
        }),
      ]),
    );
    return;
  }

  for (const evt of events) {
    const meta = auditActionMeta(evt.action);
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          className: 'mono',
          text: formatAuditTimestamp(evt.timestamp),
        }),
        el('td', {}, [
          el('div', { className: 'cell-title', text: evt.actorName }),
          el('div', {
            className: 'cell-meta',
            text: roleLabel(evt.actorRole),
          }),
        ]),
        el('td', { className: meta.cls, text: meta.label }),
        el('td', {}, [
          el('div', { className: 'cell-title', text: evt.targetLabel }),
          el('div', {
            className: 'cell-meta',
            text:
              evt.targetType === 'lecturer'
                ? 'Lecturer Account'
                : 'Repository Material',
          }),
        ]),
        el('td', { text: evt.details }),
      ]),
    );
  }
}

initDashboard();
