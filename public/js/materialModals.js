import {
  approvalLabel,
  clearChildren,
  contentTypeLabel,
  el,
  formatBytes,
} from './dom.js';
import {
  createMaterial,
  deleteMaterial,
  updateMaterial,
} from './supabaseDb.js';

export const ALLOWED_EXTENSIONS = ['.pdf', '.epub', '.pptx', '.docx', '.xls', '.xlsx'];
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function validateFileBeforeUpload(file) {
  if (!file) {
    return 'Please select a document file from your device.';
  }
  const lower = String(file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
  if (!hasAllowedExt) {
    return 'Unsupported file type. Allowed formats: PDF, EPUB, PPTX, DOCX, XLS, and XLSX.';
  }
  if (file.size <= 0) {
    return 'Uploaded file is empty.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return `File exceeds the 25 MB limit (${formatBytes(file.size)} selected).`;
  }
  return null;
}

function getManagedCourses(courses, user) {
  if (user.role === 'lecturer') {
    return courses.filter((c) => c.isAssignedToUser);
  }
  return courses;
}

function getAllowedContentTypes(user) {
  return user.role === 'lecturer'
    ? ['lecture_notes', 'past_questions', 'marking_schemes', 'results']
    : ['lecture_notes', 'past_questions'];
}

function populateLevelSelect(selectEl, selectedLevel) {
  clearChildren(selectEl);
  for (const lvl of [100, 200, 300, 400, 500]) {
    selectEl.appendChild(
      el('option', {
        value: String(lvl),
        text: `${lvl} Level`,
      }),
    );
  }
  if (selectedLevel) {
    selectEl.value = String(selectedLevel);
  }
}

export function openUploadMaterialModal(courses, user, onUploaded) {
  let overlay = document.getElementById('upload-material-modal');
  if (overlay) overlay.remove();

  const uploadableCourses = getManagedCourses(courses, user);
  const allowedTypes = getAllowedContentTypes(user);

  const feedbackBox = el('div', {
    className: 'notice',
    hidden: true,
  });

  const titleInput = el('input', {
    id: 'modal-upload-title',
    type: 'text',
    className: 'input',
    placeholder: 'e.g. Week 5: Z-Transform & Discrete Systems',
    required: 'true',
  });

  const courseSelect = el('select', {
    id: 'modal-upload-course',
    className: 'select',
    required: 'true',
  });

  const levelSelect = el('select', {
    id: 'modal-upload-level',
    className: 'select',
    required: 'true',
  });
  populateLevelSelect(levelSelect, uploadableCourses[0]?.level || 300);

  const typeSelect = el('select', {
    id: 'modal-upload-type',
    className: 'select',
    required: 'true',
  });
  for (const t of allowedTypes) {
    typeSelect.appendChild(el('option', { value: t, text: contentTypeLabel(t) }));
  }

  const semesterSelect = el(
    'select',
    {
      id: 'modal-upload-semester',
      className: 'select',
      required: 'true',
    },
    [
      el('option', { value: 'First', text: 'First Semester' }),
      el('option', { value: 'Second', text: 'Second Semester' }),
    ],
  );

  const sessionInput = el('input', {
    id: 'modal-upload-session',
    type: 'text',
    className: 'input mono',
    value: '2025/2026',
    placeholder: '2025/2026',
    required: 'true',
  });

  const fileInput = el('input', {
    id: 'modal-upload-file',
    type: 'file',
    className: 'input',
    accept: ALLOWED_EXTENSIONS.join(','),
    required: 'true',
  });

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
      levelSelect.value = String(selected.level);
      semesterSelect.value = selected.semester;
    }
  };
  courseSelect.addEventListener('change', syncFromCourse);
  syncFromCourse();

  const submitBtn = el('button', {
    type: 'submit',
    className: 'btn btn-primary',
    text: 'Upload File',
    disabled: uploadableCourses.length === 0,
  });

  const closeModal = () => {
    overlay?.remove();
  };

  const form = el('form', { className: 'form-stack' }, [
    feedbackBox,
    ...(uploadableCourses.length === 0
      ? [
          el('div', {
            className: 'notice notice-error',
            text: 'You have no ECE courses selected yet. Visit your Profile page to add the courses you teach before uploading.',
          }),
        ]
      : []),
    el('div', { className: 'upload-grid' }, [
      el('div', { className: 'field-group' }, [
        el('label', { for: 'modal-upload-title', className: 'field-label', text: 'Material Title' }),
        titleInput,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'modal-upload-course', className: 'field-label', text: 'Course' }),
        courseSelect,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'modal-upload-level', className: 'field-label', text: 'Level' }),
        levelSelect,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'modal-upload-semester', className: 'field-label', text: 'Semester' }),
        semesterSelect,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'modal-upload-session', className: 'field-label', text: 'Academic Session' }),
        sessionInput,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'modal-upload-type', className: 'field-label', text: 'Content Type' }),
        typeSelect,
      ]),
    ]),
    el('div', { className: 'field-group' }, [
      el('label', {
        for: 'modal-upload-file',
        className: 'field-label',
        text: 'Document File (PDF, EPUB, PPTX, DOCX, XLS, XLSX — max 25 MB)',
      }),
      fileInput,
    ]),
    el('div', { className: 'action-row' }, [
      el('button', {
        type: 'button',
        className: 'btn',
        text: 'Cancel',
        onClick: closeModal,
      }),
      submitBtn,
    ]),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    feedbackBox.hidden = true;

    const file = fileInput.files?.[0];
    const clientFileError = validateFileBeforeUpload(file);
    if (clientFileError) {
      feedbackBox.hidden = false;
      feedbackBox.className = 'notice notice-error';
      feedbackBox.textContent = clientFileError;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Uploading...';

    try {
      const selectedCourse = uploadableCourses.find(
        (c) => c.code === courseSelect.value,
      );
      const uploaded = await createMaterial(
        {
          title: titleInput.value.trim(),
          courseCode: courseSelect.value,
          courseTitle: selectedCourse?.title || courseSelect.value,
          level: Number(levelSelect.value),
          semester: semesterSelect.value,
          session: sessionInput.value.trim() || '2025/2026',
          contentType: typeSelect.value,
          file,
        },
        user,
      );

      closeModal();
      if (typeof onUploaded === 'function') {
        await onUploaded(uploaded);
      }
    } catch (err) {
      feedbackBox.hidden = false;
      feedbackBox.className = 'notice notice-error';
      feedbackBox.textContent =
        err instanceof Error
          ? err.message
          : 'Upload failed. Check file format, size, and course scope.';
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Upload File';
    }
  });

  overlay = el(
    'div',
    {
      id: 'upload-material-modal',
      className: 'modal-overlay is-open',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'upload-modal-heading',
    },
    [
      el('div', { className: 'modal-dialog modal-dialog-form' }, [
        el('div', { className: 'modal-header' }, [
          el('h3', {
            id: 'upload-modal-heading',
            className: 'section-title',
            text: 'Upload Course Material',
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Close',
            onClick: closeModal,
          }),
        ]),
        el('div', { className: 'modal-body-padded' }, [form]),
      ]),
    ],
  );

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeModal();
  });
  document.body.appendChild(overlay);
}

export function openEditMaterialModal(material, courses, user, onSaved) {
  let overlay = document.getElementById('edit-material-modal');
  if (overlay) overlay.remove();

  const editableCourses = getManagedCourses(courses, user);
  const allowedTypes = getAllowedContentTypes(user);

  const feedbackBox = el('div', {
    className: 'notice',
    hidden: true,
  });

  const titleInput = el('input', {
    id: 'edit-material-title',
    type: 'text',
    className: 'input',
    value: material.title,
    required: 'true',
  });

  const courseSelect = el('select', {
    id: 'edit-material-course',
    className: 'select',
    required: 'true',
  });
  for (const c of editableCourses) {
    courseSelect.appendChild(
      el('option', {
        value: c.code,
        text: `${c.code} — ${c.title} (${c.level}L)`,
      }),
    );
  }
  if (!editableCourses.some((c) => c.code === material.courseCode)) {
    courseSelect.appendChild(
      el('option', {
        value: material.courseCode,
        text: `${material.courseCode} — ${material.courseTitle}`,
      }),
    );
  }
  courseSelect.value = material.courseCode;

  const levelSelect = el('select', {
    id: 'edit-material-level',
    className: 'select',
    required: 'true',
  });
  populateLevelSelect(levelSelect, material.level);

  const semesterSelect = el(
    'select',
    {
      id: 'edit-material-semester',
      className: 'select',
      required: 'true',
    },
    [
      el('option', { value: 'First', text: 'First Semester' }),
      el('option', { value: 'Second', text: 'Second Semester' }),
    ],
  );
  semesterSelect.value = material.semester;

  const sessionInput = el('input', {
    id: 'edit-material-session',
    type: 'text',
    className: 'input mono',
    value: material.session,
    required: 'true',
  });

  const typeSelect = el('select', {
    id: 'edit-material-type',
    className: 'select',
    required: 'true',
  });
  for (const t of allowedTypes) {
    typeSelect.appendChild(el('option', { value: t, text: contentTypeLabel(t) }));
  }
  typeSelect.value = material.contentType;

  const saveBtn = el('button', {
    type: 'submit',
    className: 'btn btn-primary',
    text: 'Save Changes',
  });

  const closeModal = () => {
    overlay?.remove();
  };

  const form = el('form', { className: 'form-stack' }, [
    feedbackBox,
    el('div', { className: 'upload-grid' }, [
      el('div', { className: 'field-group' }, [
        el('label', { for: 'edit-material-title', className: 'field-label', text: 'Material Title' }),
        titleInput,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'edit-material-course', className: 'field-label', text: 'Course' }),
        courseSelect,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'edit-material-level', className: 'field-label', text: 'Level' }),
        levelSelect,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'edit-material-semester', className: 'field-label', text: 'Semester' }),
        semesterSelect,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'edit-material-session', className: 'field-label', text: 'Academic Session' }),
        sessionInput,
      ]),
      el('div', { className: 'field-group' }, [
        el('label', { for: 'edit-material-type', className: 'field-label', text: 'Content Type' }),
        typeSelect,
      ]),
    ]),
    el('div', { className: 'action-row' }, [
      el('button', {
        type: 'button',
        className: 'btn',
        text: 'Cancel',
        onClick: closeModal,
      }),
      saveBtn,
    ]),
  ]);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    feedbackBox.hidden = true;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      const selectedCourse = courses.find((c) => c.code === courseSelect.value);
      const updated = await updateMaterial(
        material.id,
        {
          title: titleInput.value.trim(),
          courseCode: courseSelect.value,
          courseTitle: selectedCourse?.title || material.courseTitle,
          level: Number(levelSelect.value),
          semester: semesterSelect.value,
          session: sessionInput.value.trim(),
          contentType: typeSelect.value,
        },
        user,
      );
      closeModal();
      if (typeof onSaved === 'function') {
        await onSaved(updated);
      }
    } catch (err) {
      feedbackBox.hidden = false;
      feedbackBox.className = 'notice notice-error';
      feedbackBox.textContent =
        err instanceof Error ? err.message : 'Could not update material.';
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Changes';
    }
  });

  overlay = el(
    'div',
    {
      id: 'edit-material-modal',
      className: 'modal-overlay is-open',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'edit-modal-heading',
    },
    [
      el('div', { className: 'modal-dialog modal-dialog-form' }, [
        el('div', { className: 'modal-header' }, [
          el('h3', {
            id: 'edit-modal-heading',
            className: 'section-title',
            text: `Edit Material — ${material.courseCode}`,
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Close',
            onClick: closeModal,
          }),
        ]),
        el('div', { className: 'modal-body-padded' }, [form]),
      ]),
    ],
  );

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeModal();
  });
  document.body.appendChild(overlay);
}

export function openDeleteConfirmModal(material, onDeleted, user = null) {
  let overlay = document.getElementById('delete-confirm-modal');
  if (overlay) overlay.remove();

  const feedbackBox = el('div', {
    className: 'notice notice-error',
    hidden: true,
  });

  const confirmBtn = el('button', {
    type: 'button',
    className: 'btn btn-danger',
    text: 'Delete Material',
  });

  const closeModal = () => {
    overlay?.remove();
  };

  confirmBtn.addEventListener('click', async () => {
    feedbackBox.hidden = true;
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Deleting...';

    try {
      await deleteMaterial(material.id, material.storageKey, user);
      closeModal();
      if (typeof onDeleted === 'function') {
        await onDeleted(material.id);
      }
    } catch (err) {
      feedbackBox.hidden = false;
      feedbackBox.textContent =
        err instanceof Error ? err.message : 'Could not delete material.';
    } finally {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Delete Material';
    }
  });

  overlay = el(
    'div',
    {
      id: 'delete-confirm-modal',
      className: 'modal-overlay is-open',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'delete-modal-heading',
    },
    [
      el('div', { className: 'modal-dialog modal-dialog-confirm' }, [
        el('div', { className: 'modal-header' }, [
          el('h3', {
            id: 'delete-modal-heading',
            className: 'section-title',
            text: 'Confirm Material Deletion',
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-sm',
            text: 'Close',
            onClick: closeModal,
          }),
        ]),
        el('div', { className: 'modal-body-padded form-stack' }, [
          feedbackBox,
          el('p', {
            className: 'section-caption',
            text: `Are you sure you want to permanently remove "${material.title}" (${material.courseCode} · ${contentTypeLabel(material.contentType)} · ${approvalLabel(material.approvalStatus)})? This deletes the file from private storage.`,
          }),
        ]),
        el('div', { className: 'modal-footer' }, [
          el('button', {
            type: 'button',
            className: 'btn',
            text: 'Cancel',
            onClick: closeModal,
          }),
          confirmBtn,
        ]),
      ]),
    ],
  );

  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeModal();
  });
  document.body.appendChild(overlay);
}
