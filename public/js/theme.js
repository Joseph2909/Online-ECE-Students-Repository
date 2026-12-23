const THEME_STORAGE_KEY = 'iuo_ece_theme';
const DISMISSED_TIPS_KEY = 'iuo_ece_dismissed_tips';

export function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  if (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

export function applyTheme(theme) {
  const normalized = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', normalized);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  syncThemeButtons(normalized);
}

function createThemeIcon(kind) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');

  if (kind === 'sun') {
    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '4');
    svg.appendChild(circle);
    for (const [x1, y1, x2, y2] of [
      ['12', '2', '12', '4'],
      ['12', '20', '12', '22'],
      ['4.93', '4.93', '6.34', '6.34'],
      ['17.66', '17.66', '19.07', '19.07'],
      ['2', '12', '4', '12'],
      ['20', '12', '22', '12'],
      ['6.34', '17.66', '4.93', '19.07'],
      ['19.07', '4.93', '17.66', '6.34'],
    ]) {
      const line = document.createElementNS(svgNS, 'line');
      line.setAttribute('x1', x1);
      line.setAttribute('y1', y1);
      line.setAttribute('x2', x2);
      line.setAttribute('y2', y2);
      svg.appendChild(line);
    }
  } else {
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z');
    svg.appendChild(path);
  }
  return svg;
}

export function syncThemeButtons(currentTheme) {
  const isDark = currentTheme === 'dark';
  const buttons = document.querySelectorAll('[data-theme-toggle]');
  for (const btn of buttons) {
    btn.setAttribute(
      'aria-label',
      isDark ? 'Switch to light mode' : 'Switch to dark mode',
    );
    btn.setAttribute('aria-pressed', String(isDark));
    btn.textContent = '';
    btn.appendChild(createThemeIcon(isDark ? 'sun' : 'moon'));
    const label = document.createElement('span');
    label.textContent = isDark ? 'Light' : 'Dark';
    btn.appendChild(label);
  }
}

export function initThemeToggle() {
  const current =
    document.documentElement.getAttribute('data-theme') || getSavedTheme();
  applyTheme(current);

  const buttons = document.querySelectorAll('[data-theme-toggle]');
  for (const btn of buttons) {
    if (btn.dataset.themeBound === '1') continue;
    btn.dataset.themeBound = '1';
    btn.addEventListener('click', () => {
      const active = document.documentElement.getAttribute('data-theme');
      applyTheme(active === 'dark' ? 'light' : 'dark');
    });
  }
}

function createEyeIcon(isVisible) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '18');
  svg.setAttribute('height', '18');

  if (isVisible) {
    const p1 = document.createElementNS(svgNS, 'path');
    p1.setAttribute(
      'd',
      'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94',
    );
    const p2 = document.createElementNS(svgNS, 'path');
    p2.setAttribute(
      'd',
      'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19',
    );
    const p3 = document.createElementNS(svgNS, 'path');
    p3.setAttribute('d', 'M14.12 14.12a3 3 0 1 1-4.24-4.24');
    const line = document.createElementNS(svgNS, 'line');
    line.setAttribute('x1', '1');
    line.setAttribute('y1', '1');
    line.setAttribute('x2', '23');
    line.setAttribute('y2', '23');
    svg.appendChild(p1);
    svg.appendChild(p2);
    svg.appendChild(p3);
    svg.appendChild(line);
  } else {
    const p = document.createElementNS(svgNS, 'path');
    p.setAttribute('d', 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z');
    const circle = document.createElementNS(svgNS, 'circle');
    circle.setAttribute('cx', '12');
    circle.setAttribute('cy', '12');
    circle.setAttribute('r', '3');
    svg.appendChild(p);
    svg.appendChild(circle);
  }
  return svg;
}

export function initPasswordToggles() {
  const buttons = document.querySelectorAll('[data-password-toggle]');
  for (const btn of buttons) {
    if (btn.dataset.toggleBound === '1') continue;
    btn.dataset.toggleBound = '1';
    const targetId = btn.getAttribute('data-password-toggle');
    const input = targetId ? document.getElementById(targetId) : null;
    if (!input) continue;

    const renderState = () => {
      const visible = input.type === 'text';
      btn.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', String(visible));
      btn.textContent = '';
      btn.appendChild(createEyeIcon(visible));
    };

    renderState();
    btn.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      renderState();
    });
  }
}

function getDismissedTips() {
  try {
    const raw = localStorage.getItem(DISMISSED_TIPS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveDismissedTip(tipId) {
  try {
    const set = getDismissedTips();
    set.add(tipId);
    localStorage.setItem(DISMISSED_TIPS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage errors
  }
}

export function renderGuideTip(containerEl, tipId, text) {
  if (!containerEl) return;
  if (getDismissedTips().has(tipId)) {
    containerEl.hidden = true;
    return;
  }

  containerEl.textContent = '';
  containerEl.className = 'guide-tip';
  containerEl.hidden = false;

  const body = document.createElement('div');
  body.className = 'guide-tip-body';

  const label = document.createElement('span');
  label.className = 'guide-tip-label';
  label.textContent = 'Tip';

  const message = document.createElement('span');
  message.className = 'guide-tip-text';
  message.textContent = text;

  body.appendChild(label);
  body.appendChild(message);

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'guide-tip-dismiss';
  dismissBtn.textContent = 'Dismiss';
  dismissBtn.setAttribute('aria-label', 'Dismiss helpful tip');
  dismissBtn.addEventListener('click', () => {
    saveDismissedTip(tipId);
    containerEl.hidden = true;
  });

  containerEl.appendChild(body);
  containerEl.appendChild(dismissBtn);
}

const CREATOR_INFO = {
  name: 'Omoruyi Enosagie Joseph',
  links: [
    {
      id: 'github',
      label: 'GitHub',
      href: 'https://github.com/Joseph2909',
      external: true,
    },
    {
      id: 'email',
      label: 'Email',
      href: 'mailto:enosaomoruyi04@gmail.com',
      external: false,
    },
    {
      id: 'twitter',
      label: 'Twitter',
      href: 'https://x.com/JosephOmoruyi29',
      external: true,
    },
    {
      id: 'tiktok',
      label: 'TikTok',
      href: 'https://www.tiktok.com/@joseph.omoruyi',
      external: true,
    },
  ],
};

function createSocialIcon(id) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.classList.add('site-footer-icon');

  if (id === 'github') {
    svg.setAttribute('fill', 'currentColor');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute(
      'd',
      'M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.18-3.37-1.18-.45-1.15-1.11-1.46-1.11-1.46-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.9 1.53 2.35 1.09 2.92.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02A9.56 9.56 0 0 1 12 6.84c.85 0 1.71.11 2.51.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.68-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z',
    );
    svg.appendChild(path);
    return svg;
  }

  if (id === 'email') {
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('x', '3');
    rect.setAttribute('y', '5');
    rect.setAttribute('width', '18');
    rect.setAttribute('height', '14');
    rect.setAttribute('rx', '2');
    const poly = document.createElementNS(svgNS, 'path');
    poly.setAttribute('d', 'm3 7 9 6 9-6');
    svg.appendChild(rect);
    svg.appendChild(poly);
    return svg;
  }

  if (id === 'twitter') {
    svg.setAttribute('fill', 'currentColor');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute(
      'd',
      'M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.21-6.82-5.97 6.82H1.67l7.73-8.84L1.25 2.25h6.83l4.71 6.23 5.45-6.23zm-1.16 17.52h1.83L7.08 4.13H5.12l11.96 15.64z',
    );
    svg.appendChild(path);
    return svg;
  }

  if (id === 'tiktok') {
    svg.setAttribute('fill', 'currentColor');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute(
      'd',
      'M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.3 0 .59.05.86.13V9.4a6.33 6.33 0 0 0-.86-.06A6.34 6.34 0 0 0 3.14 15.7a6.34 6.34 0 0 0 10.82 4.48 6.27 6.27 0 0 0 1.86-4.48V8.72a8.26 8.26 0 0 0 4.84 1.56V6.84a4.8 4.8 0 0 1-1.07-.15z',
    );
    svg.appendChild(path);
    return svg;
  }

  return svg;
}

export function renderSiteFooter(parentEl, { variant = 'app' } = {}) {
  if (!parentEl) return null;
  const existing = parentEl.querySelector(':scope > .site-footer');
  if (existing) return existing;

  const footer = document.createElement('footer');
  footer.className =
    variant === 'auth' ? 'site-footer site-footer-auth' : 'site-footer';
  footer.setAttribute('aria-label', 'Developer credit and links');

  const inner = document.createElement('div');
  inner.className = 'site-footer-inner';

  const credit = document.createElement('div');
  credit.className = 'site-footer-credit';

  const builtBy = document.createElement('div');
  builtBy.className = 'site-footer-name';
  builtBy.appendChild(document.createTextNode('Built by '));
  const strong = document.createElement('strong');
  strong.textContent = CREATOR_INFO.name;
  builtBy.appendChild(strong);

  credit.appendChild(builtBy);

  const nav = document.createElement('nav');
  nav.className = 'site-footer-links';
  nav.setAttribute('aria-label', 'Creator social links');

  for (const item of CREATOR_INFO.links) {
    const a = document.createElement('a');
    a.className = 'site-footer-link';
    a.href = item.href;
    if (item.external) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    a.appendChild(createSocialIcon(item.id));
    const span = document.createElement('span');
    span.textContent = item.label;
    a.appendChild(span);
    nav.appendChild(a);
  }

  inner.appendChild(credit);
  inner.appendChild(nav);
  footer.appendChild(inner);
  parentEl.appendChild(footer);
  return footer;
}

/* ==========================================================================
   Confirmation Modals (Sign Out & Account Deletion)
   ========================================================================== */

export function openConfirmModal({
  title = 'Please Confirm',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  allowBackdropClose = true,
} = {}) {
  return new Promise((resolve) => {
    const existing = document.getElementById('app-confirm-modal');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.id = 'app-confirm-modal';
    overlay.className = 'confirm-modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-labelledby', 'app-confirm-title');

    const card = document.createElement('div');
    card.className = `confirm-modal-card${danger ? ' is-danger' : ''}`;

    const titleEl = document.createElement('h3');
    titleEl.id = 'app-confirm-title';
    titleEl.className = 'confirm-modal-title';
    titleEl.textContent = title;

    const msgEl = document.createElement('p');
    msgEl.className = 'confirm-modal-message';
    msgEl.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'confirm-modal-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn';
    cancelBtn.textContent = cancelLabel;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    confirmBtn.textContent = confirmLabel;

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      resolve(value);
    };

    const onKeyDown = (event) => {
      if (event.key === 'Escape' && allowBackdropClose) {
        finish(false);
      }
    };

    cancelBtn.addEventListener('click', () => finish(false));
    confirmBtn.addEventListener('click', () => finish(true));
    if (allowBackdropClose) {
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) finish(false);
      });
    }
    document.addEventListener('keydown', onKeyDown);

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    card.appendChild(titleEl);
    card.appendChild(msgEl);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
    cancelBtn.focus();
  });
}

export function openSignOutConfirmModal() {
  return openConfirmModal({
    title: 'Sign Out?',
    message:
      'Are you sure you want to sign out of your IUO ECE Repository account?',
    confirmLabel: 'Yes, Sign Out',
    cancelLabel: 'Stay Signed In',
    danger: false,
  });
}

/* ==========================================================================
   Blocking First-Time Interactive Guided Tutorial Tour
   ========================================================================== */

const TOUR_STORAGE_PREFIX = 'iuo_ece_tour_done_v1_';

function getTourStorageKey(user) {
  const idPart = (user?.id || user?.email || 'guest').toLowerCase();
  return `${TOUR_STORAGE_PREFIX}${idPart}`;
}

export function hasCompletedTour(user) {
  try {
    return localStorage.getItem(getTourStorageKey(user)) === '1';
  } catch {
    return false;
  }
}

export function markTourCompleted(user) {
  try {
    localStorage.setItem(getTourStorageKey(user), '1');
  } catch {
    // ignore storage errors
  }
}

function getTourStepsForRole(role) {
  if (role === 'lecturer') {
    return [
      {
        title: 'Welcome, Lecturer!',
        image: '/assets/images/hero-study-bot.jpg',
        alt: 'Friendly study mascot waving with notebooks',
        description:
          'This quick walkthrough shows where everything lives so you can upload and manage your course materials effortlessly.',
        bullets: [
          'Use the left menu to switch between Dashboard, Materials, and Profile.',
          'Toggle Light or Dark mode anytime from the top bar.',
        ],
      },
      {
        title: 'Pick the Courses You Teach',
        image: '/assets/images/profile-badge.jpg',
        alt: 'Lecturer ID badge illustration',
        description:
          'Head to your Profile page first and check every course you teach so they appear in your upload menu.',
        bullets: [
          'Only courses assigned to you will accept uploads.',
          'Update your course list anytime on Profile.',
        ],
      },
      {
        title: 'Upload & Manage Materials',
        image: '/assets/images/ece-books.jpg',
        alt: 'Stack of pastel engineering textbooks and highlighter',
        description:
          'Upload Lecture Notes, Past Questions, Marking Schemes, and Results in PDF, PPTX, DOCX, EPUB, or Excel formats.',
        bullets: [
          'Past questions need approval before students can see them.',
          'Marking schemes and results stay private from students.',
        ],
      },
      {
        title: 'Approve & Track from Dashboard',
        image: '/assets/images/auth-welcome.jpg',
        alt: 'Open engineering notebook with sparkles',
        description:
          'Your Dashboard summarizes your uploads and lists pending past questions awaiting your review.',
        bullets: [
          'Edit, approve, reject, or delete files in one click.',
          'Quiet sticky-note tips stay on each page if you need a refresher.',
        ],
      },
    ];
  }

  if (role === 'admin') {
    return [
      {
        title: 'Welcome, Administrator!',
        image: '/assets/images/hero-study-bot.jpg',
        alt: 'Friendly study mascot waving with notebooks',
        description:
          'Here is a quick tour of your departmental control hub for managing lecturers, courses, and repository quality.',
        bullets: [
          'Navigate between Dashboard, Materials, and Profile using the sidebar.',
          'Switch Light and Dark modes anytime from the top bar.',
        ],
      },
      {
        title: 'Review Lecturer Accounts',
        image: '/assets/images/profile-badge.jpg',
        alt: 'Badge illustration',
        description:
          'Approve or decline new lecturer registrations from your Dashboard before they can upload to the repository.',
        bullets: [
          'Inspect each lecturer’s uploads right from the accounts table.',
          'Deleting a lecturer preserves their files as "former lecturer".',
        ],
      },
      {
        title: 'Manage ECE Courses',
        image: '/assets/images/ece-books.jpg',
        alt: 'Stack of pastel engineering textbooks and highlighter',
        description:
          'Add or remove 100L–500L courses directly from Dashboard — changes sync everywhere right away.',
        bullets: [
          'Keep course codes accurate (e.g. ECE 301).',
          'Use Materials to browse, edit, hide, or remove notes & past questions.',
        ],
      },
      {
        title: 'Track Repository Activity',
        image: '/assets/images/auth-welcome.jpg',
        alt: 'Open engineering notebook with sparkles',
        description:
          'Check the Repository Activity Log on your Dashboard to monitor approvals, deletions, and restricted-file access.',
        bullets: [
          'Marking schemes and results remain view-only for audit safety.',
          'You can replay this tour anytime from your Profile page.',
        ],
      },
    ];
  }

  // Student (default)
  return [
    {
      title: 'Welcome to Your Study Hub!',
      image: '/assets/images/hero-study-bot.jpg',
      alt: 'Friendly ECE study mascot waving with notebooks',
      description:
        'Everything for your Electrical & Computer Engineering courses is organized here. Let’s take a quick 30-second tour before you begin!',
      bullets: [
        'Use the left menu to move between Dashboard, Materials, and Profile.',
        'Switch between Light and Dark mode anytime in the top right.',
      ],
    },
    {
      title: 'Find Notes & Past Questions',
      image: '/assets/images/ece-books.jpg',
      alt: 'Pastel engineering textbooks, highlighter, and notebook',
      description:
        'Open Materials to browse lecture notes, slides, and approved past questions from 100L to 500L.',
      bullets: [
        'Filter by course code, level, semester, or content type.',
        'Click View to read PDFs right in the browser or Download to keep a copy.',
      ],
    },
    {
      title: 'Bookmark to Your Dashboard',
      image: '/assets/images/auth-welcome.jpg',
      alt: 'Open spiral notebook with paper planes and sparkles',
      description:
        'Tap "Save to Dashboard" on any material so it stays pinned right on your home screen for fast exam revision.',
      bullets: [
        'Toggle between Grid View and List View on your Dashboard.',
        'Removing a saved file only unbookmarks it for your account.',
      ],
    },
    {
      title: 'Check Your Profile Anytime',
      image: '/assets/images/profile-badge.jpg',
      alt: 'Student ID badge illustration',
      description:
        'Visit Profile to check your department, matric number, level, and saved study list — or replay this tour anytime.',
      bullets: [
        'After this tour, you’ll see gentle sticky-note tips you can dismiss.',
        'You are all set — happy studying!',
      ],
    },
  ];
}

export function startGuidedTour(user, { force = false } = {}) {
  if (!user) return;
  if (!force && hasCompletedTour(user)) return;
  if (document.getElementById('guided-tour-overlay')) return;

  const steps = getTourStepsForRole(user.role);
  if (steps.length === 0) return;

  const appShell = document.querySelector('.app-shell');
  if (appShell) {
    appShell.setAttribute('inert', '');
    appShell.setAttribute('aria-hidden', 'true');
  }
  hidePageSkeleton();
  document.body.classList.add('tour-locked');

  let index = 0;

  const overlay = document.createElement('div');
  overlay.id = 'guided-tour-overlay';
  overlay.className = 'tour-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'tour-step-title');

  // Block interactions outside the tour card completely (no backdrop close, no Escape)
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) {
      event.stopPropagation();
      event.preventDefault();
    }
  });

  const blockKeys = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  document.addEventListener('keydown', blockKeys, true);

  const card = document.createElement('div');
  card.className = 'tour-card';
  overlay.appendChild(card);

  const closeTour = () => {
    markTourCompleted(user);
    document.removeEventListener('keydown', blockKeys, true);
    document.body.classList.remove('tour-locked');
    if (appShell) {
      appShell.removeAttribute('inert');
      appShell.removeAttribute('aria-hidden');
    }
    overlay.remove();
  };

  const renderStep = () => {
    const step = steps[index];
    const isLast = index === steps.length - 1;
    card.textContent = '';

    const topRow = document.createElement('div');
    topRow.className = 'tour-top-row';

    const badge = document.createElement('span');
    badge.className = 'tour-step-badge';
    badge.textContent = `Tutorial · Step ${index + 1} of ${steps.length}`;

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.className = 'tour-skip-btn';
    skipBtn.textContent = 'Skip';
    skipBtn.addEventListener('click', closeTour);

    topRow.appendChild(badge);
    topRow.appendChild(skipBtn);

    const artWrap = document.createElement('div');
    artWrap.className = 'tour-art-wrap';
    const img = document.createElement('img');
    img.src = step.image;
    img.alt = step.alt;
    artWrap.appendChild(img);

    const title = document.createElement('h2');
    title.id = 'tour-step-title';
    title.className = 'tour-title';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = step.title;
    title.appendChild(titleSpan);

    const desc = document.createElement('p');
    desc.className = 'tour-description';
    desc.textContent = step.description;

    const list = document.createElement('ul');
    list.className = 'tour-bullets';
    for (const bullet of step.bullets) {
      const li = document.createElement('li');
      li.textContent = bullet;
      list.appendChild(li);
    }

    const footer = document.createElement('div');
    footer.className = 'tour-footer';

    const dots = document.createElement('div');
    dots.className = 'tour-dots';
    dots.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < steps.length; i += 1) {
      const dot = document.createElement('span');
      dot.className = `tour-dot${i === index ? ' is-active' : ''}`;
      dots.appendChild(dot);
    }

    const navBtns = document.createElement('div');
    navBtns.className = 'tour-nav-btns';

    if (index > 0) {
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'btn btn-sm';
      backBtn.textContent = 'Back';
      backBtn.addEventListener('click', () => {
        index -= 1;
        renderStep();
      });
      navBtns.appendChild(backBtn);
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'btn btn-primary btn-sm';
    nextBtn.textContent = isLast ? 'Start Exploring' : 'Next';
    nextBtn.addEventListener('click', () => {
      if (isLast) {
        closeTour();
      } else {
        index += 1;
        renderStep();
      }
    });
    navBtns.appendChild(nextBtn);

    footer.appendChild(dots);
    footer.appendChild(navBtns);

    card.appendChild(topRow);
    card.appendChild(artWrap);
    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(list);
    card.appendChild(footer);

    nextBtn.focus();
  };

  renderStep();
  document.body.appendChild(overlay);
}

/* ==========================================================================
   Page-Level Skeleton Screen & Smooth Scroll Reveal Animations
   ========================================================================== */

export function hidePageSkeleton() {
  const skeleton = document.getElementById('page-skeleton');
  if (!skeleton || skeleton.dataset.hiding === '1') return;
  skeleton.dataset.hiding = '1';
  skeleton.classList.add('is-hidden');
  skeleton.setAttribute('aria-hidden', 'true');
  requestAnimationFrame(revealInViewportNow);
  setTimeout(() => {
    skeleton.remove();
  }, 260);
}

let revealObserver = null;
let revealMutationObserver = null;

function isReducedMotionPreferred() {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function revealElement(el) {
  el.classList.add('is-visible');
  if (revealObserver) {
    revealObserver.unobserve(el);
  }
}

function revealInViewportNow() {
  const pending = document.querySelectorAll('.scroll-reveal:not(.is-visible)');
  const vh = window.innerHeight || document.documentElement.clientHeight || 800;
  for (const el of pending) {
    if (el.hidden) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    if (rect.top < vh + 24 && rect.bottom > -24) {
      revealElement(el);
    }
  }
}

function registerRevealTargets(root = document) {
  const selector = [
    '.header-hero',
    '.guide-tip',
    '.surface',
    '.kpi-cell',
    '.saved-card',
    '.landing-reveal',
    '.site-footer',
  ].join(',');

  const nodes = [];
  if (root instanceof Element && root.matches(selector)) {
    nodes.push(root);
  }
  if (root.querySelectorAll) {
    for (const el of root.querySelectorAll(selector)) {
      nodes.push(el);
    }
  }

  for (const el of nodes) {
    if (el.dataset.revealBound === '1') continue;
    el.dataset.revealBound = '1';

    if (isReducedMotionPreferred() || !('IntersectionObserver' in window)) {
      el.classList.add('scroll-reveal', 'is-visible');
      continue;
    }

    // Light stagger for sibling cards (KPIs, saved cards)
    if (el.classList.contains('kpi-cell') || el.classList.contains('saved-card')) {
      const siblings = el.parentElement
        ? Array.from(el.parentElement.children)
        : [];
      const siblingIdx = Math.max(0, siblings.indexOf(el));
      const delayMs = Math.min((siblingIdx % 4) * 65, 195);
      el.style.setProperty('--reveal-delay', `${delayMs}ms`);
    }

    el.classList.add('scroll-reveal');
    if (revealObserver) {
      revealObserver.observe(el);
    }
  }

  // Trigger immediate reveal for anything already visible on screen
  requestAnimationFrame(revealInViewportNow);
}

export function initScrollAnimations() {
  if (typeof window === 'undefined') return;

  if (!revealObserver && 'IntersectionObserver' in window && !isReducedMotionPreferred()) {
    revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            revealElement(entry.target);
          }
        }
      },
      {
        threshold: 0.06,
        rootMargin: '0px 0px -18px 0px',
      },
    );

    // Passive scroll & resize safety check so nothing stays hidden on quirky mobile viewports
    window.addEventListener('scroll', revealInViewportNow, { passive: true });
    window.addEventListener('resize', revealInViewportNow, { passive: true });
  }

  registerRevealTargets(document);

  if (!revealMutationObserver && 'MutationObserver' in window) {
    revealMutationObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node instanceof Element) {
            registerRevealTargets(node);
          }
        }
        if (
          mutation.type === 'attributes' &&
          mutation.attributeName === 'hidden' &&
          mutation.target instanceof Element &&
          !mutation.target.hidden
        ) {
          registerRevealTargets(mutation.target);
        }
      }
    });

    const container =
      document.querySelector('.main-column') ||
      document.querySelector('.landing-page') ||
      document.querySelector('.auth-page') ||
      document.body;
    revealMutationObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden'],
    });
  }
}
