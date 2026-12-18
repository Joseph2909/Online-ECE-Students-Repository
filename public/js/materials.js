import { apiRequest } from './api.js';
import {
  approvalLabel,
  approvalStateClass,
  clearChildren,
  contentTypeLabel,
  el,
  formatBytes,
} from './dom.js';
import {
  openDeleteConfirmModal,
  openEditMaterialModal,
  validateFileBeforeUpload,
} from './materialModals.js';
import { initAppShell, openPreviewModal } from './shell.js';
import {
  createMaterial,
  loadCourses,
  loadMaterials as fetchSupabaseMaterials,
  removeSavedBookmark,
  saveMaterialBookmark,
  triggerMaterialDownload,
  updateMaterial,
} from './supabaseDb.js';

let currentSession = null;
let cachedCourses = [];

function buildFilterParams() {
  return {
    search: document.getElementById('filter-search')?.value.trim() || '',
    level: document.getElementById('filter-level')?.value || '',
    semester: document.getElementById('filter-semester')?.value || '',
    contentType: document.getElementById('filter-type')?.value || '',
  };
}

function showUploadFeedback(message, isError = false) {
  const box = document.getElementById('upload-feedback');
  if (!box) return;
  box.hidden = false;
  box.className = `notice ${isError ? 'notice-error' : 'notice-ok'}`;
  box.textContent = message;
}

function showMaterialsFeedback(message, isError = false) {
  const box = document.getElementById('materials-feedback');
  if (!box) return;
  box.hidden = false;
  box.className = `notice ${isError ? 'notice-error' : 'notice-ok'}`;
  box.textContent = message;
}

function renderMaterialsTable(materials) {
  const tbody = document.getElementById('materials-table-body');
  const countEl = document.getElementById('materials-result-count');
  if (!tbody) return;

  clearChildren(tbody);
  if (countEl) {
    const scopeNote =
      currentSession?.user?.role === 'lecturer'
        ? ' — Lecture notes & approved past questions across ECE, plus marking schemes & results for your courses only'
        : currentSession?.user?.role === 'student'
          ? ' — Lecture notes, slides, and approved past questions across 100L–500L'
          : '';
    countEl.textContent = `${materials.length} record${materials.length === 1 ? '' : 's'} available${scopeNote}`;
  }

  if (materials.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '8',
          className: 'empty-state',
          text: 'No materials match your active filters.',
        }),
      ]),
    );
    return;
  }

  for (const item of materials) {
    const actionButtons = [
      el('button', {
        type: 'button',
        className: 'btn btn-sm',
        text: 'View',
        onClick: () => openPreviewModal(item),
      }),
    ];

    if (item.canDownload !== false) {
      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: 'Download',
          onClick: (event) =>
            triggerMaterialDownload(item, event.currentTarget, (msg) =>
              showMaterialsFeedback(msg, true),
            ),
        }),
      );
    }

    if (currentSession?.user?.role === 'student' && item.canSave) {
      const saveBtn = el('button', {
        type: 'button',
        className: item.isSaved ? 'btn btn-sm' : 'btn btn-sm btn-primary',
        text: item.isSaved ? 'Saved' : 'Save to Dashboard',
        'aria-pressed': item.isSaved ? 'true' : 'false',
        title: item.isSaved
          ? 'Saved to Dashboard (click to remove)'
          : 'Save this file to your Dashboard',
        onClick: async () => {
          try {
            if (item.isSaved) {
              await removeSavedBookmark(item.id);
              showMaterialsFeedback(`Removed "${item.title}" from your Dashboard.`);
            } else {
              await saveMaterialBookmark(item.id);
              showMaterialsFeedback(`Saved "${item.title}" to your Dashboard.`);
            }
            await loadMaterials();
          } catch (err) {
            showMaterialsFeedback(
              err instanceof Error ? err.message : 'Could not update saved materials.',
              true,
            );
          }
        },
      });
      actionButtons.push(saveBtn);
    }

    if (item.canManage) {
      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: 'Edit',
          onClick: () =>
            openEditMaterialModal(item, cachedCourses, currentSession.user, async () => {
              showMaterialsFeedback(`Updated "${item.title}" (${item.courseCode}).`);
              await loadMaterials();
            }),
        }),
      );

      const canApprove =
        item.approvalStatus !== 'approved' &&
        (currentSession?.user?.role === 'admin' ||
          item.contentType === 'past_questions');

      if (canApprove) {
        actionButtons.push(
          el('button', {
            type: 'button',
            className: 'btn btn-sm btn-primary',
            text: 'Approve',
            onClick: async () => {
              try {
                await updateMaterial(
                  item.id,
                  { approvalStatus: 'approved' },
                  currentSession.user,
                );
                showMaterialsFeedback(`Approved "${item.title}" (${item.courseCode}).`);
                await loadMaterials();
              } catch (err) {
                showMaterialsFeedback(
                  err instanceof Error ? err.message : 'Could not approve material.',
                  true,
                );
              }
            },
          }),
        );
      }

      if (currentSession?.user?.role === 'admin') {
        actionButtons.push(
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: item.isHidden ? 'Unhide' : 'Hide',
            onClick: async () => {
              const nextHidden = !item.isHidden;
              try {
                await updateMaterial(
                  item.id,
                  { isHidden: nextHidden },
                  currentSession.user,
                );
                showMaterialsFeedback(
                  nextHidden
                    ? `Hidden "${item.title}" from student view.`
                    : `Restored "${item.title}" visibility for students.`,
                );
                await loadMaterials();
              } catch (err) {
                showMaterialsFeedback(
                  err instanceof Error
                    ? err.message
                    : 'Could not update visibility.',
                  true,
                );
              }
            },
          }),
        );
      }

      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-danger',
          text: 'Delete',
          onClick: () =>
            openDeleteConfirmModal(
              item,
              async () => {
                showMaterialsFeedback(`Deleted "${item.title}" (${item.courseCode}).`);
                await loadMaterials();
              },
              currentSession?.user,
            ),
        }),
      );
    } else if (currentSession?.user?.role === 'admin') {
      actionButtons.push(
        el('span', { className: 'cell-meta', text: 'View-only' }),
      );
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
          el('div', { text: item.uploaderName }),
          el('div', { className: 'cell-meta mono', text: item.uploadDate }),
        ]),
        el('td', {}, statusChildren),
        el('td', {}, [el('div', { className: 'action-row' }, actionButtons)]),
      ]),
    );
  }
}

async function loadMaterials() {
  try {
    const result = await fetchSupabaseMaterials(
      buildFilterParams(),
      currentSession?.user,
    );
    renderMaterialsTable(result.materials || []);
  } catch (err) {
    renderMaterialsTable([]);
    showMaterialsFeedback(
      err instanceof Error ? err.message : 'Could not load materials from Supabase.',
      true,
    );
  }
}

async function initUploadSection(user) {
  const section = document.getElementById('upload-section');
  const cta = document.getElementById('materials-upload-cta');
  if (!section) return;

  if (user.role !== 'lecturer' && user.role !== 'admin') {
    section.remove();
    cta?.remove();
    return;
  }

  section.hidden = false;
  if (cta) cta.hidden = false;

  const caption = document.getElementById('upload-scope-caption');
  const courseSelect = document.getElementById('upload-course');
  const levelSelect = document.getElementById('upload-level');
  const typeSelect = document.getElementById('upload-type');
  const semesterSelect = document.getElementById('upload-semester');
  const form = document.getElementById('upload-form');
  const submitBtn = document.getElementById('upload-submit-btn');

  if (caption) {
    caption.textContent =
      user.role === 'lecturer'
        ? 'You may upload files strictly to courses you teach (configure in Profile). Past questions upload as Pending Review until approved by an assigned lecturer or admin.'
        : 'Admins may upload Lecture Notes & Slides or Past Questions across all ECE courses. Marking schemes and results remain lecturer-owned and view-only audit for Admin.';
  }

  cachedCourses = await loadCourses(user);
  const uploadableCourses =
    user.role === 'lecturer'
      ? cachedCourses.filter((c) => c.isAssignedToUser)
      : cachedCourses;

  if (courseSelect) {
    clearChildren(courseSelect);
    for (const c of uploadableCourses) {
      courseSelect.appendChild(
        el('option', {
          value: c.code,
          text: `${c.code} — ${c.title} (${c.level}L)`,
        }),
      );
    }

    const syncFromCourse = () => {
      const selected = uploadableCourses.find((c) => c.code === courseSelect.value);
      if (selected) {
        if (semesterSelect) semesterSelect.value = selected.semester;
        if (levelSelect) levelSelect.value = String(selected.level);
      }
    };
    courseSelect.addEventListener('change', syncFromCourse);
    syncFromCourse();
  }

  if (uploadableCourses.length === 0 && user.role === 'lecturer') {
    showUploadFeedback(
      'You currently have no ECE courses selected. Go to Profile to select the courses you teach before uploading.',
      true,
    );
    if (submitBtn) submitBtn.disabled = true;
  }

  if (typeSelect) {
    clearChildren(typeSelect);
    const allowedTypes =
      user.role === 'lecturer'
        ? ['lecture_notes', 'past_questions', 'marking_schemes', 'results']
        : ['lecture_notes', 'past_questions'];

    for (const t of allowedTypes) {
      typeSelect.appendChild(
        el('option', {
          value: t,
          text: contentTypeLabel(t),
        }),
      );
    }
  }

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const feedback = document.getElementById('upload-feedback');
    if (feedback) feedback.hidden = true;

    const titleInput = document.getElementById('upload-title-input');
    const sessionInput = document.getElementById('upload-session');
    const fileInput = document.getElementById('upload-file');

    const file = fileInput?.files?.[0];
    const clientFileError = validateFileBeforeUpload(file);
    if (clientFileError) {
      showUploadFeedback(clientFileError, true);
      return;
    }

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Uploading...';
    }

    try {
      const selectedCourse = uploadableCourses.find(
        (c) => c.code === courseSelect?.value,
      );
      const uploaded = await createMaterial(
        {
          title: titleInput?.value.trim() || '',
          courseCode: courseSelect?.value || '',
          courseTitle: selectedCourse?.title || courseSelect?.value || '',
          level: Number(levelSelect?.value || 300),
          semester: semesterSelect?.value || 'First',
          session: sessionInput?.value.trim() || '2025/2026',
          contentType: typeSelect?.value || '',
          file,
        },
        user,
      );

      showUploadFeedback(
        `Uploaded "${uploaded.title}" to ${uploaded.courseCode} (${approvalLabel(uploaded.approvalStatus)}).`,
        false,
      );
      if (titleInput) titleInput.value = '';
      if (fileInput) fileInput.value = '';
      await loadMaterials();
    } catch (err) {
      showUploadFeedback(
        err instanceof Error
          ? err.message
          : 'Upload failed. Check course assignment, file signature, and size.',
        true,
      );
    } finally {
      if (submitBtn) {
        submitBtn.disabled = uploadableCourses.length === 0;
        submitBtn.textContent = 'Upload File to Private Storage';
      }
    }
  });
}

async function loadPermissionProbes() {
  const sectionEl = document.getElementById('probes-section');
  const listEl = document.getElementById('permission-probes-list');
  const outputEl = document.getElementById('probe-output');
  if (!sectionEl || !listEl || !outputEl) return;

  if (currentSession?.user?.role === 'student') {
    sectionEl.remove();
    return;
  }

  sectionEl.hidden = false;
  const res = await apiRequest('/api/permissions/summary');
  clearChildren(listEl);

  const probes = res.data?.probes || [];
  for (const probe of probes) {
    listEl.appendChild(
      el('div', { className: 'probe-row' }, [
        el('div', {}, [
          el('div', { className: 'cell-title', text: probe.label }),
          el('div', {
            className: 'cell-meta',
            text: `${probe.method} ${probe.endpoint} — ${probe.rule}`,
          }),
        ]),
        el('button', {
          type: 'button',
          className: 'btn btn-sm',
          text: 'Test Server Response',
          onClick: async () => {
            outputEl.hidden = false;
            outputEl.textContent = `Sending ${probe.method} ${probe.endpoint}...`;
            const probeRes = await apiRequest(probe.endpoint, {
              method: probe.method,
              body: probe.body || undefined,
            });
            const summary = {
              httpStatus: probeRes.status,
              allowed: probeRes.ok,
              response: probeRes.data,
            };
            outputEl.textContent = JSON.stringify(summary, null, 2);
          },
        }),
      ]),
    );
  }
}

async function initMaterialsPage() {
  currentSession = await initAppShell({
    activeNav: 'materials',
    breadcrumbText: 'Materials',
  });
  if (!currentSession) return;

  const { user } = currentSession;
  const searchInput = document.getElementById('filter-search');
  const levelSelect = document.getElementById('filter-level');
  const semesterSelect = document.getElementById('filter-semester');
  const typeSelect = document.getElementById('filter-type');
  const resetBtn = document.getElementById('filter-reset');
  const listTitleEl = document.getElementById('materials-list-title');

  if (user.role === 'student') {
    if (listTitleEl) {
      listTitleEl.textContent = 'Lecture Notes & Approved Past Questions';
    }
  } else if (typeSelect) {
    typeSelect.appendChild(
      el('option', { value: 'marking_schemes', text: 'Marking Schemes' }),
    );
    typeSelect.appendChild(el('option', { value: 'results', text: 'Results' }));
  }

  const triggerReload = () => {
    loadMaterials();
  };

  searchInput?.addEventListener('input', triggerReload);
  levelSelect?.addEventListener('change', triggerReload);
  semesterSelect?.addEventListener('change', triggerReload);
  typeSelect?.addEventListener('change', triggerReload);
  resetBtn?.addEventListener('click', () => {
    if (searchInput) searchInput.value = '';
    if (levelSelect) levelSelect.value = '';
    if (semesterSelect) semesterSelect.value = '';
    if (typeSelect) typeSelect.value = '';
    loadMaterials();
  });

  await initUploadSection(user);
  await Promise.all([loadMaterials(), loadPermissionProbes()]);
}

initMaterialsPage();
