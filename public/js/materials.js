import { apiRequest } from './api.js';
import {
  approvalLabel,
  approvalStateClass,
  clearChildren,
  contentTypeLabel,
  el,
  formatBytes,
} from './dom.js';
import { initAppShell, openPreviewModal } from './shell.js';

let currentSession = null;

function buildQueryParams() {
  const params = new URLSearchParams();
  const search = document.getElementById('filter-search')?.value.trim();
  const level = document.getElementById('filter-level')?.value;
  const semester = document.getElementById('filter-semester')?.value;
  const contentType = document.getElementById('filter-type')?.value;

  if (search) params.set('search', search);
  if (level) params.set('level', level);
  if (semester) params.set('semester', semester);
  if (contentType) params.set('contentType', contentType);
  return params.toString();
}

function showUploadFeedback(message, isError = false) {
  const box = document.getElementById('upload-feedback');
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
    countEl.textContent = `${materials.length} record${materials.length === 1 ? '' : 's'} returned by server`;
  }

  if (materials.length === 0) {
    tbody.appendChild(
      el('tr', {}, [
        el('td', {
          colSpan: '8',
          className: 'empty-state',
          text: 'No accessible materials match your active filters.',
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
      el('a', {
        href: `/api/materials/${encodeURIComponent(item.id)}/download`,
        className: 'btn btn-sm',
        text: 'Download',
      }),
    ];

    if (currentSession?.user?.role === 'student' && item.canSave) {
      const saveBtn = el('button', {
        type: 'button',
        className: item.isSaved ? 'btn btn-sm btn-primary' : 'btn btn-sm',
        text: item.isSaved ? 'Saved' : 'Save',
        onClick: async () => {
          const method = item.isSaved ? 'DELETE' : 'POST';
          const res = await apiRequest(`/api/saved/${encodeURIComponent(item.id)}`, {
            method,
          });
          if (res.ok) {
            await loadMaterials();
          }
        },
      });
      actionButtons.push(saveBtn);
    }

    if (
      currentSession?.user?.role === 'admin' &&
      item.canManage &&
      item.approvalStatus !== 'approved'
    ) {
      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-primary',
          text: 'Approve',
          onClick: async () => {
            const res = await apiRequest(`/api/materials/${encodeURIComponent(item.id)}`, {
              method: 'PATCH',
              body: { approvalStatus: 'approved' },
            });
            if (res.ok) {
              await loadMaterials();
            }
          },
        }),
      );
    }

    if (item.canManage) {
      actionButtons.push(
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-danger',
          text: 'Delete',
          onClick: async () => {
            const res = await apiRequest(`/api/materials/${encodeURIComponent(item.id)}`, {
              method: 'DELETE',
            });
            if (res.ok) {
              await loadMaterials();
            }
          },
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
        el('td', {}, [
          el('div', { text: item.uploaderName }),
          el('div', { className: 'cell-meta mono', text: item.uploadDate }),
        ]),
        el('td', {}, [
          el('span', {
            className: approvalStateClass(item.approvalStatus),
            text: approvalLabel(item.approvalStatus),
          }),
        ]),
        el('td', {}, [el('div', { className: 'action-row' }, actionButtons)]),
      ]),
    );
  }
}

async function loadMaterials() {
  const qs = buildQueryParams();
  const url = qs ? `/api/materials?${qs}` : '/api/materials';
  const res = await apiRequest(url);
  if (res.ok && res.data) {
    renderMaterialsTable(res.data.materials || []);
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
  const typeSelect = document.getElementById('upload-type');
  const semesterSelect = document.getElementById('upload-semester');
  const form = document.getElementById('upload-form');
  const submitBtn = document.getElementById('upload-submit-btn');

  if (caption) {
    caption.textContent =
      user.role === 'lecturer'
        ? 'You may upload files strictly to your assigned ECE courses. Uploaded past questions start as Pending Review until approved by an Admin.'
        : 'Admins may upload Lecture Notes & Slides or Past Questions across all ECE courses. Marking schemes and results remain lecturer-owned and view-only audit for Admin.';
  }

  const coursesRes = await apiRequest('/api/courses');
  const allCourses = coursesRes.data?.courses || [];
  const uploadableCourses =
    user.role === 'lecturer'
      ? allCourses.filter((c) => c.isAssignedToUser)
      : allCourses;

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

    const syncSemesterFromCourse = () => {
      const selected = uploadableCourses.find((c) => c.code === courseSelect.value);
      if (selected && semesterSelect) {
        semesterSelect.value = selected.semester;
      }
    };
    courseSelect.addEventListener('change', syncSemesterFromCourse);
    syncSemesterFromCourse();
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
    if (!file) {
      showUploadFeedback('Please select a file from your device before uploading.', true);
      return;
    }

    const selectedCourse = uploadableCourses.find(
      (c) => c.code === courseSelect?.value,
    );

    const formData = new FormData();
    formData.append('title', titleInput?.value.trim() || '');
    formData.append('courseCode', courseSelect?.value || '');
    formData.append('contentType', typeSelect?.value || '');
    formData.append('semester', semesterSelect?.value || 'First');
    formData.append('session', sessionInput?.value.trim() || '2025/2026');
    if (selectedCourse) {
      formData.append('level', String(selectedCourse.level));
    }
    formData.append('file', file);

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Uploading...';
    }

    try {
      const res = await apiRequest('/api/materials', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        showUploadFeedback(
          res.data?.error || 'Upload failed. Check course assignment and file type.',
          true,
        );
        return;
      }

      const uploaded = res.data?.material;
      showUploadFeedback(
        `Uploaded "${uploaded.title}" to ${uploaded.courseCode} (${approvalLabel(uploaded.approvalStatus)}).`,
        false,
      );
      if (titleInput) titleInput.value = '';
      if (fileInput) fileInput.value = '';
      await loadMaterials();
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Upload File to Private Storage';
      }
    }
  });
}

async function loadPermissionProbes() {
  const listEl = document.getElementById('permission-probes-list');
  const outputEl = document.getElementById('probe-output');
  if (!listEl || !outputEl) return;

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

  const searchInput = document.getElementById('filter-search');
  const levelSelect = document.getElementById('filter-level');
  const semesterSelect = document.getElementById('filter-semester');
  const typeSelect = document.getElementById('filter-type');
  const resetBtn = document.getElementById('filter-reset');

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

  await Promise.all([
    initUploadSection(currentSession.user),
    loadMaterials(),
    loadPermissionProbes(),
  ]);
}

initMaterialsPage();
