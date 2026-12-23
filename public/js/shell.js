import { supabase } from '/src/supabaseClient.js';
import { apiRequest } from './api.js';
import {
  clearChildren,
  contentTypeLabel,
  el,
  formatBytes,
  roleLabel,
} from './dom.js';
import {
  ensureUserProfile,
  getMaterialSignedUrl,
  normalizeChosenDepartment,
  triggerMaterialDownload,
} from './supabaseDb.js';
import {
  initScrollAnimations,
  initThemeToggle,
  openSignOutConfirmModal,
  renderSiteFooter,
  startGuidedTour,
} from './theme.js';

function createNavIcon(kind) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('nav-icon');

  const path = document.createElementNS(svgNS, 'path');
  if (kind === 'dashboard') {
    path.setAttribute('d', 'M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z');
  } else if (kind === 'materials') {
    path.setAttribute('d', 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5z');
  } else {
    path.setAttribute('d', 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z');
  }
  svg.appendChild(path);
  return svg;
}

let previewRequestSeq = 0;

export async function openPreviewModal(material) {
  const overlay = document.getElementById('preview-modal');
  const titleEl = document.getElementById('preview-modal-title');
  const frameEl = document.getElementById('preview-modal-frame');
  const downloadBtn = document.getElementById('preview-modal-download');
  const modalBody = frameEl?.parentElement;
  if (!overlay || !titleEl || !frameEl || !downloadBtn || !modalBody) return;

  const requestId = ++previewRequestSeq;
  titleEl.textContent = `${material.courseCode} — ${material.title}`;
  const allowDownload = material.canDownload !== false;

  const existingFallback = modalBody.querySelector('.preview-nonpdf');
  if (existingFallback) {
    existingFallback.remove();
  }

  const isPdf =
    material.mimeType === 'application/pdf' ||
    String(material.fileName || '').toLowerCase().endsWith('.pdf');
  const ext = String(material.fileName || '').split('.').pop()?.toUpperCase() || 'FILE';

  downloadBtn.hidden = !allowDownload;
  downloadBtn.href = '#';
  downloadBtn.textContent = isPdf ? 'Download PDF' : `Download ${ext}`;
  downloadBtn.onclick = null;

  frameEl.hidden = true;
  frameEl.src = 'about:blank';

  const loadingPanel = el('div', { className: 'preview-nonpdf' }, [
    el('div', { className: 'cell-title', text: material.fileName || material.title }),
    el('div', { className: 'section-caption', text: 'Generating secure signed URL...' }),
  ]);
  modalBody.appendChild(loadingPanel);
  overlay.classList.add('is-open');

  try {
    const [viewUrl, downloadUrl] = await Promise.all([
      isPdf ? getMaterialSignedUrl(material, 'view') : Promise.resolve(''),
      allowDownload ? getMaterialSignedUrl(material, 'download') : Promise.resolve(''),
    ]);

    if (requestId !== previewRequestSeq) return;
    loadingPanel.remove();

    if (allowDownload && downloadUrl) {
      downloadBtn.hidden = false;
      downloadBtn.href = downloadUrl;
      downloadBtn.setAttribute('download', material.fileName || 'document');
      downloadBtn.onclick = (event) => {
        event.preventDefault();
        triggerMaterialDownload(material, downloadBtn);
      };
    } else {
      downloadBtn.hidden = true;
      downloadBtn.href = '#';
    }

    if (isPdf) {
      frameEl.hidden = false;
      frameEl.src = allowDownload ? viewUrl : `${viewUrl}#toolbar=0`;
    } else {
      frameEl.hidden = true;
      frameEl.src = 'about:blank';
      const children = [
        el('div', { className: 'cell-title', text: `${material.fileName}` }),
        el('div', {
          className: 'cell-meta',
          text: `${contentTypeLabel(material.contentType)} · ${formatBytes(material.fileSizeBytes)} · ${material.courseCode}`,
        }),
        el('div', {
          className: 'section-caption',
          text: allowDownload
            ? `Browser preview is available for PDF files. Download this ${ext} document to open it on your device.`
            : `View-only audit policy: downloading ${contentTypeLabel(material.contentType).toLowerCase()} (${ext}) is disabled for Administrator accounts.`,
        }),
      ];
      if (allowDownload) {
        children.push(
          el('button', {
            type: 'button',
            className: 'btn btn-primary btn-sm',
            text: `Download ${ext} File`,
            onClick: (event) => triggerMaterialDownload(material, event.currentTarget),
          }),
        );
      }
      modalBody.appendChild(el('div', { className: 'preview-nonpdf' }, children));
    }
  } catch (err) {
    if (requestId !== previewRequestSeq) return;
    loadingPanel.remove();
    downloadBtn.hidden = true;
    modalBody.appendChild(
      el('div', { className: 'preview-nonpdf' }, [
        el('div', {
          className: 'notice notice-error',
          text:
            err instanceof Error
              ? err.message
              : 'Could not generate a signed URL for this private file.',
        }),
      ]),
    );
  }
}

export function closePreviewModal() {
  const overlay = document.getElementById('preview-modal');
  const frameEl = document.getElementById('preview-modal-frame');
  if (!overlay || !frameEl) return;
  overlay.classList.remove('is-open');
  frameEl.src = 'about:blank';
}

export async function initAppShell({ activeNav, breadcrumbText }) {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    window.location.href = '/login';
    return null;
  }

  let meResult = await apiRequest('/api/auth/me', { skipAuthRedirect: true });
  if (!meResult.ok || !meResult.data?.user) {
    const syncResult = await apiRequest('/api/auth/supabase-session', {
      method: 'POST',
      skipAuthRedirect: true,
      body: { accessToken: session.access_token },
    });
    if (!syncResult.ok || !syncResult.data?.user) {
      window.location.href = '/login';
      return null;
    }
    meResult = syncResult;
  }

  const { user, capabilities } = meResult.data;
  if (user.accountStatus !== 'approved') {
    window.location.href = '/pending.html';
    return null;
  }

  const sbProfile = await ensureUserProfile(user);
  if (sbProfile && Array.isArray(sbProfile.assigned_courses)) {
    user.assignedCourses = sbProfile.assigned_courses;
  }
  const chosenDepartment =
    normalizeChosenDepartment(session.user?.user_metadata?.department) ||
    normalizeChosenDepartment(sbProfile?.department) ||
    normalizeChosenDepartment(user.department);
  if (chosenDepartment) {
    user.department = chosenDepartment;
  }

  document.documentElement.setAttribute('data-role', user.role);
  initThemeToggle();
  renderSiteFooter(document.querySelector('.main-column'), { variant: 'app' });
  initScrollAnimations();

  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const menuToggle = document.getElementById('menu-toggle');
  const breadcrumbEl = document.getElementById('topbar-breadcrumb');
  const topbarRoleEl = document.getElementById('topbar-role');
  const topbarSignout = document.getElementById('topbar-signout');

  if (sidebar) {
    clearChildren(sidebar);

    const brand = el('div', { className: 'sidebar-brand' }, [
      el('a', { href: '/dashboard.html', className: 'brand-mark' }, [
        el('span', { className: 'brand-monogram' }, [
          el('img', {
            src: '/assets/aistudio/images_c86c6bc5.png',
            alt: 'Igbinedion University Okada logo',
            className: 'brand-monogram-img',
          }),
        ]),
        el('span', {}, [
          el('span', { className: 'brand-title', text: 'IUO ECE Repository' }),
          el('span', {
            className: 'brand-subtitle',
            text: 'Igbinedion University Okada',
          }),
        ]),
      ]),
    ]);

    const navItems = [
      { id: 'dashboard', label: 'Dashboard', href: '/dashboard.html' },
      { id: 'materials', label: 'Materials', href: '/materials.html' },
      { id: 'profile', label: 'Profile', href: '/profile.html' },
    ];

    const nav = el('nav', { className: 'sidebar-nav', 'aria-label': 'Primary' }, [
      el('div', { className: 'nav-section-label', text: 'Navigation' }),
      ...navItems.map((item) =>
        el(
          'a',
          {
            href: item.href,
            className: `nav-link${activeNav === item.id ? ' is-active' : ''}`,
          },
          [createNavIcon(item.id), el('span', { text: item.label })],
        ),
      ),
    ]);

    const roleMeta =
      user.role === 'student' && user.level
        ? `${roleLabel(user.role)} · ${user.level} Level`
        : user.role === 'lecturer'
          ? `${roleLabel(user.role)} · ${user.assignedCourses.length} Courses`
          : `${roleLabel(user.role)} · Department Audit`;

    const handleLogout = async () => {
      const confirmed = await openSignOutConfirmModal();
      if (!confirmed) return;
      await Promise.all([
        supabase.auth.signOut(),
        apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }),
      ]);
      window.location.href = '/login';
    };

    const footer = el('div', { className: 'sidebar-footer' }, [
      el('div', { className: 'sidebar-user-name', text: user.fullName }),
      el('div', { className: 'sidebar-user-meta', text: roleMeta }),
      el('div', { className: 'sidebar-actions' }, [
        el('button', {
          type: 'button',
          className: 'btn btn-sm btn-full',
          text: 'Sign Out',
          onClick: handleLogout,
        }),
      ]),
    ]);

    sidebar.appendChild(brand);
    sidebar.appendChild(nav);
    sidebar.appendChild(footer);
  }

  if (breadcrumbEl) {
    clearChildren(breadcrumbEl);
    breadcrumbEl.appendChild(document.createTextNode('ECE Repository / '));
    breadcrumbEl.appendChild(el('strong', { text: breadcrumbText }));
  }

  if (topbarRoleEl) {
    topbarRoleEl.textContent = `Signed in as ${roleLabel(user.role)}`;
  }

  if (topbarSignout) {
    topbarSignout.addEventListener('click', async () => {
      const confirmed = await openSignOutConfirmModal();
      if (!confirmed) return;
      await Promise.all([
        supabase.auth.signOut(),
        apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }),
      ]);
      window.location.href = '/login';
    });
  }

  const closeDrawer = () => {
    sidebar?.classList.remove('is-open');
    backdrop?.classList.remove('is-open');
    menuToggle?.setAttribute('aria-expanded', 'false');
  };

  if (menuToggle && sidebar && backdrop) {
    menuToggle.addEventListener('click', () => {
      const open = sidebar.classList.toggle('is-open');
      backdrop.classList.toggle('is-open', open);
      menuToggle.setAttribute('aria-expanded', String(open));
    });
    backdrop.addEventListener('click', closeDrawer);
  }

  const modalCloseBtn = document.getElementById('preview-modal-close');
  const modalOverlay = document.getElementById('preview-modal');
  if (modalCloseBtn) {
    modalCloseBtn.addEventListener('click', closePreviewModal);
  }
  if (modalOverlay) {
    modalOverlay.addEventListener('click', (event) => {
      if (event.target === modalOverlay) {
        closePreviewModal();
      }
    });
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeDrawer();
      closePreviewModal();
      document.getElementById('upload-material-modal')?.remove();
      document.getElementById('edit-material-modal')?.remove();
      document.getElementById('delete-confirm-modal')?.remove();
      document.getElementById('admin-lecturer-uploads-modal')?.remove();
      document.getElementById('delete-lecturer-modal')?.remove();
      document.getElementById('delete-course-modal')?.remove();
    }
  });

  startGuidedTour(user);
  return { user, capabilities };
}
