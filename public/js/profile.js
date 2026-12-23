import { supabase } from '/src/supabaseClient.js';
import { apiRequest } from './api.js';
import {
  clearChildren,
  contentTypeLabel,
  el,
  roleLabel,
} from './dom.js';
import { initAppShell, openPreviewModal } from './shell.js';
import {
  loadCourses,
  loadSavedMaterials,
  normalizeChosenDepartment,
  removeSavedBookmark,
  triggerMaterialDownload,
  updateLecturerCourses,
} from './supabaseDb.js';
import {
  hidePageSkeleton,
  openConfirmModal,
  openSignOutConfirmModal,
  renderGuideTip,
  startGuidedTour,
} from './theme.js';

function renderProfileIdentity(user, capabilities) {
  const kvGrid = document.getElementById('profile-kv-grid');
  const policyText = document.getElementById('profile-policy-summary');
  if (policyText) {
    policyText.textContent = capabilities.summary;
  }
  if (!kvGrid) return;
  clearChildren(kvGrid);

  const chosenDepartment = normalizeChosenDepartment(user.department);
  const fields = [
    { label: 'Full Name', value: user.fullName },
    { label: 'University Email', value: user.email, mono: true },
    { label: 'Role', value: roleLabel(user.role) },
    { label: 'Matriculation / Staff ID', value: user.identifier, mono: true },
    {
      label: 'Department',
      value:
        chosenDepartment ||
        (user.role === 'admin' ? user.department : 'Not selected'),
    },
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

    let saved = [];
    try {
      saved = await loadSavedMaterials(user);
    } catch (err) {
      container.appendChild(
        el('div', {
          className: 'notice notice-error',
          text: err instanceof Error ? err.message : 'Could not load saved materials.',
        }),
      );
      return;
    }

    if (saved.length === 0) {
      container.appendChild(
        el('div', {
          className: 'empty-state',
          text: 'You have not saved any materials yet. Visit the Materials page to bookmark items.',
        }),
      );
      return;
    }

    const downloadFeedback = el('div', {
      className: 'notice notice-error',
      hidden: true,
      style: 'margin-bottom: 12px;',
    });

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
                el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Download',
                  onClick: (event) =>
                    triggerMaterialDownload(item, event.currentTarget, (msg) => {
                      downloadFeedback.hidden = false;
                      downloadFeedback.textContent = msg;
                    }),
                }),
                el('button', {
                  type: 'button',
                  className: 'btn btn-sm',
                  text: 'Remove',
                  onClick: async () => {
                    await removeSavedBookmark(item.id);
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
    container.appendChild(downloadFeedback);
    container.appendChild(tableWrap);
    return;
  }

  if (user.role === 'lecturer') {
    if (titleEl) titleEl.textContent = 'Courses You Teach';
    if (captionEl) {
      captionEl.textContent =
        'Select the ECE courses you teach. Uploads, edits, marking schemes, results, and past question approvals are enforced within these courses.';
    }

    const allCourses = await loadCourses(user);
    const selectedCodes = new Set(user.assignedCourses || []);

    const feedbackBox = el('div', {
      id: 'lecturer-courses-feedback',
      className: 'notice',
      hidden: true,
    });
    feedbackBox.hidden = true;
    feedbackBox.style.marginBottom = '16px';

    const saveBtn = el('button', {
      type: 'button',
      className: 'btn btn-primary',
      text: 'Save Courses Taught',
    });

    const summarySpan = el('span', {
      className: 'cell-meta mono',
      text: `${selectedCodes.size} course${selectedCodes.size === 1 ? '' : 's'} selected`,
    });

    const tableWrap = el('div', { className: 'table-wrap' });
    tableWrap.appendChild(
      el('table', { className: 'data-table' }, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', { text: 'Teach' }),
            el('th', { text: 'Course Code' }),
            el('th', { text: 'Course Title' }),
            el('th', { text: 'Level' }),
            el('th', { text: 'Semester' }),
          ]),
        ]),
        el(
          'tbody',
          {},
          allCourses.map((c) => {
            const checkbox = el('input', {
              type: 'checkbox',
              className: 'table-checkbox',
              checked: selectedCodes.has(c.code),
              'aria-label': `Teach ${c.code} ${c.title}`,
            });
            checkbox.addEventListener('change', () => {
              if (checkbox.checked) {
                selectedCodes.add(c.code);
              } else {
                selectedCodes.delete(c.code);
              }
              summarySpan.textContent = `${selectedCodes.size} course${selectedCodes.size === 1 ? '' : 's'} selected`;
            });

            const row = el('tr', { className: 'course-select-row' }, [
              el('td', {}, [checkbox]),
              el('td', { className: 'mono cell-title', text: c.code }),
              el('td', { text: c.title }),
              el('td', { className: 'mono', text: `${c.level}L` }),
              el('td', { text: `${c.semester} Semester` }),
            ]);

            row.addEventListener('click', (event) => {
              if (event.target === checkbox) return;
              checkbox.checked = !checkbox.checked;
              checkbox.dispatchEvent(new Event('change'));
            });

            return row;
          }),
        ),
      ]),
    );

    saveBtn.addEventListener('click', async () => {
      feedbackBox.hidden = true;
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';

      try {
        const result = await updateLecturerCourses(Array.from(selectedCodes));
        const updatedCourses =
          result.user?.assignedCourses ||
          result.profile?.assigned_courses ||
          Array.from(selectedCodes);

        user.assignedCourses = updatedCourses;
        const updatedUser = result.user || user;
        renderProfileIdentity(
          updatedUser,
          result.capabilities || {
            summary: `Lecturer assigned to ${updatedCourses.join(', ') || 'no courses'}.`,
          },
        );
        const sidebarMeta = document.querySelector('.sidebar-user-meta');
        if (sidebarMeta) {
          sidebarMeta.textContent = `${roleLabel(updatedUser.role)} · ${updatedCourses.length} Courses`;
        }
        feedbackBox.hidden = false;
        feedbackBox.className = 'notice notice-ok';
        feedbackBox.textContent =
          updatedCourses.length > 0
            ? `Saved ${updatedCourses.length} taught course(s): ${updatedCourses.join(', ')}.`
            : 'Saved. You currently have 0 ECE courses selected.';
      } catch (err) {
        feedbackBox.hidden = false;
        feedbackBox.className = 'notice notice-error';
        feedbackBox.textContent =
          err instanceof Error
            ? err.message
            : 'Could not update your taught courses.';
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Courses Taught';
      }
    });

    const footerActions = el('div', {
      className: 'surface-header',
      style: 'margin-top: 16px; margin-bottom: 0;',
    }, [summarySpan, saveBtn]);

    container.appendChild(feedbackBox);
    container.appendChild(tableWrap);
    container.appendChild(footerActions);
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

  try {
    renderProfileIdentity(session.user, session.capabilities);

  const tipEl = document.getElementById('profile-guide-tip');
  if (session.user.role === 'student') {
    renderGuideTip(
      tipEl,
      'profile-student',
      'Your selected department and academic level appear above. Below you can view, download, or unbookmark saved study materials.',
    );
  } else if (session.user.role === 'lecturer') {
    renderGuideTip(
      tipEl,
      'profile-lecturer',
      'Check the boxes for every course you teach and click Save Courses Taught so those courses appear in your upload dropdown.',
    );
  } else {
    renderGuideTip(
      tipEl,
      'profile-admin',
      'Review your administrator details above. To add or remove courses or approve lecturers, open Dashboard from the left menu.',
    );
  }

  await renderRoleScopeSection(session.user);

  const replayTourBtn = document.getElementById('profile-replay-tour-btn');
  replayTourBtn?.addEventListener('click', () => {
    startGuidedTour(session.user, { force: true });
  });

  const signoutBtn = document.getElementById('profile-signout-btn');
  signoutBtn?.addEventListener('click', async () => {
    const confirmed = await openSignOutConfirmModal();
    if (!confirmed) return;
    await Promise.all([
      supabase.auth.signOut(),
      apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }),
    ]);
    window.location.href = '/login';
  });

  const deleteSection = document.getElementById('delete-account-section');
  const deleteBtn = document.getElementById('profile-delete-account-btn');
  const deleteErrEl = document.getElementById('delete-account-error');

  if (deleteSection && session.user.role !== 'admin') {
    deleteSection.hidden = false;
    deleteBtn?.addEventListener('click', async () => {
      if (deleteErrEl) {
        deleteErrEl.hidden = true;
        deleteErrEl.textContent = '';
      }

      const firstConfirm = await openConfirmModal({
        title: 'Delete Account',
        message: 'Are you sure you want to Delete your account?',
        confirmLabel: 'Yes, Continue',
        cancelLabel: 'Cancel',
        danger: true,
        allowBackdropClose: false,
      });
      if (!firstConfirm) return;

      const secondConfirm = await openConfirmModal({
        title: 'Final Confirmation',
        message:
          'Are you REALLY sure this is what you want to do? You would lose your account.',
        confirmLabel: 'Yes, Delete My Account',
        cancelLabel: 'Keep My Account',
        danger: true,
        allowBackdropClose: false,
      });
      if (!secondConfirm) return;

      deleteBtn.disabled = true;
      deleteBtn.textContent = 'Deleting...';

      try {
        let {
          data: { session: sbSession },
        } = await supabase.auth.getSession();
        if (!sbSession?.access_token) {
          const refreshed = await supabase.auth.refreshSession();
          sbSession = refreshed.data?.session || null;
        }

        const accessToken = sbSession?.access_token || '';
        const authUserId = sbSession?.user?.id || '';
        if (!accessToken || !authUserId) {
          throw new Error(
            'Your sign-in session expired. Please sign out, sign back in, and try deleting your account again.',
          );
        }

        const res = await apiRequest('/api/auth/account', {
          method: 'DELETE',
          skipAuthRedirect: true,
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          body: {
            confirmed: true,
            accessToken,
          },
        });

        if (!res.ok || res.data?.authDeleted !== true) {
          throw new Error(
            res.data?.error ||
              'Could not permanently delete your account from Supabase. Please try again.',
          );
        }

        try {
          await supabase.auth.signOut({ scope: 'local' });
        } catch {
          // User already deleted from Supabase Auth
        }
        window.location.href = '/login?deleted=1';
      } catch (err) {
        if (deleteErrEl) {
          deleteErrEl.hidden = false;
          deleteErrEl.textContent =
            err instanceof Error
              ? err.message
              : 'Could not delete your account.';
        }
        deleteBtn.disabled = false;
        deleteBtn.textContent = 'Delete Account';
      }
      });
    }
  } finally {
    hidePageSkeleton();
  }
}

initProfilePage();
