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
  title: 'President of ECESA 2026/2027 Session',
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

  const titleEl = document.createElement('div');
  titleEl.className = 'site-footer-title';
  titleEl.textContent = CREATOR_INFO.title;

  credit.appendChild(builtBy);
  credit.appendChild(titleEl);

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
