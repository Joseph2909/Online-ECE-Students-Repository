import { supabase } from '/src/supabaseClient.js';
import { apiRequest } from './api.js';
import { clearChildren, el } from './dom.js';
import {
  hidePageSkeleton,
  initPasswordToggles,
  initScrollAnimations,
  initThemeToggle,
  renderSiteFooter,
} from './theme.js';

const tabSignIn = document.getElementById('tab-signin');
const tabRegister = document.getElementById('tab-register');
const formSignIn = document.getElementById('signin-form');
const formRegister = document.getElementById('register-form');
const authFeedback = document.getElementById('auth-feedback');
const signInErrorEl = document.getElementById('signin-error');
const signUpErrorEl = document.getElementById('signup-error');

const signInRoleStudent = document.getElementById('signin-role-student');
const signInRoleLecturer = document.getElementById('signin-role-lecturer');
const signUpRoleStudent = document.getElementById('signup-role-student');
const signUpRoleLecturer = document.getElementById('signup-role-lecturer');

const regLevelGroup = document.getElementById('reg-level-group');
const regCoursesGroup = document.getElementById('reg-courses-group');
const regCoursesList = document.getElementById('reg-courses-list');
const regIdLabel = document.getElementById('reg-id-label');
const regIdInput = document.getElementById('reg-identifier');
const regRoleNote = document.getElementById('signup-role-note');
const regSubmitBtn = document.getElementById('reg-submit-btn');

let signInRole = 'student';
let signUpRole = 'student';

function showFeedback(message, isError = true) {
  if (!authFeedback) return;
  authFeedback.hidden = false;
  authFeedback.className = `notice ${isError ? 'notice-error' : 'notice-ok'}`;
  authFeedback.textContent = message;
}

function showFormError(targetEl, message, isSuccess = false) {
  if (!targetEl) {
    showFeedback(message, !isSuccess);
    return;
  }
  targetEl.hidden = false;
  targetEl.className = `cell-meta ${isSuccess ? 'state-ok' : 'state-danger'}`;
  targetEl.textContent = message;
}

function clearFeedback() {
  if (authFeedback) {
    authFeedback.hidden = true;
    authFeedback.textContent = '';
  }
  if (signInErrorEl) {
    signInErrorEl.hidden = true;
    signInErrorEl.textContent = '';
  }
  if (signUpErrorEl) {
    signUpErrorEl.hidden = true;
    signUpErrorEl.textContent = '';
  }
}

function redirectAfterAuth(user) {
  if (user.accountStatus === 'approved') {
    window.location.href = '/dashboard.html';
  } else {
    window.location.href = '/pending.html';
  }
}

function setAuthTab(mode) {
  clearFeedback();
  const isSignIn = mode === 'signin';
  tabSignIn?.classList.toggle('is-active', isSignIn);
  tabRegister?.classList.toggle('is-active', !isSignIn);
  if (formSignIn) formSignIn.hidden = !isSignIn;
  if (formRegister) formRegister.hidden = isSignIn;
}

function setSignInRole(role) {
  signInRole = role;
  signInRoleStudent?.classList.toggle('is-active', role === 'student');
  signInRoleLecturer?.classList.toggle('is-active', role === 'lecturer');
}

function setSignUpRole(role) {
  signUpRole = role;
  const isStudent = role === 'student';
  signUpRoleStudent?.classList.toggle('is-active', isStudent);
  signUpRoleLecturer?.classList.toggle('is-active', !isStudent);

  if (regLevelGroup) regLevelGroup.hidden = !isStudent;
  if (regCoursesGroup) regCoursesGroup.hidden = isStudent;

  if (regIdLabel) {
    regIdLabel.textContent = isStudent ? 'Matriculation Number' : 'Staff ID Number';
  }
  if (regIdInput) {
    regIdInput.placeholder = isStudent
      ? '12/345678/ENG'
      : 'IUO/STAFF/ECE/044';
  }
  if (regRoleNote) {
    regRoleNote.textContent = isStudent
      ? 'Use your @iuokada.edu.ng email address. Student accounts get immediate access after verification.'
      : 'Use your @iuokada.edu.ng email address. Lecturer accounts start as Pending until verified by the department.';
  }
  if (regSubmitBtn) {
    regSubmitBtn.textContent = isStudent
      ? 'Create Student Account'
      : 'Submit Lecturer Application';
  }
}

tabSignIn?.addEventListener('click', () => setAuthTab('signin'));
tabRegister?.addEventListener('click', () => setAuthTab('register'));

signInRoleStudent?.addEventListener('click', () => setSignInRole('student'));
signInRoleLecturer?.addEventListener('click', () => setSignInRole('lecturer'));

signUpRoleStudent?.addEventListener('click', () => setSignUpRole('student'));
signUpRoleLecturer?.addEventListener('click', () => setSignUpRole('lecturer'));

async function exchangeSupabaseSession(session, extra = {}) {
  const res = await apiRequest('/api/auth/supabase-session', {
    method: 'POST',
    skipAuthRedirect: true,
    body: {
      accessToken: session.access_token,
      ...extra,
    },
  });
  return res;
}

formSignIn?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFeedback();
  const email = document.getElementById('login-email')?.value.trim() || '';
  const password = document.getElementById('login-password')?.value || '';
  const submitBtn = formSignIn.querySelector('button[type="submit"]');

  if (submitBtn) submitBtn.disabled = true;
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      showFormError(signInErrorEl, error.message || 'Sign in failed.');
      return;
    }

    if (!data?.session?.access_token) {
      showFormError(
        signInErrorEl,
        'No active session was created. Confirm your email before logging in.',
      );
      return;
    }

    const sessionRes = await exchangeSupabaseSession(data.session, {
      role: signInRole,
    });
    if (!sessionRes.ok) {
      showFormError(
        signInErrorEl,
        sessionRes.data?.error || 'Could not establish application session.',
      );
      return;
    }

    window.location.href = '/';
  } catch (err) {
    showFormError(
      signInErrorEl,
      err instanceof Error ? err.message : 'Unable to reach authentication service.',
    );
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
});

formRegister?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFeedback();
  const fullName = document.getElementById('reg-name')?.value.trim() || '';
  const department =
    document.getElementById('reg-department')?.value.trim() ||
    'Computer Engineering';
  const email = document.getElementById('reg-email')?.value.trim() || '';
  const identifier = regIdInput?.value.trim() || '';
  const level = Number(document.getElementById('reg-level')?.value || 300);
  const password = document.getElementById('reg-password')?.value || '';

  const assignedCourses = [];
  if (signUpRole === 'lecturer' && regCoursesList) {
    const checkboxes = regCoursesList.querySelectorAll('input[type="checkbox"]:checked');
    for (const box of checkboxes) {
      assignedCourses.push(box.value);
    }
  }

  if (regSubmitBtn) regSubmitBtn.disabled = true;
  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
          department,
          role: signUpRole,
          identifier,
          level: signUpRole === 'student' ? level : null,
          assigned_courses: signUpRole === 'lecturer' ? assignedCourses : [],
        },
      },
    });

    if (error) {
      showFormError(signUpErrorEl, error.message || 'Could not create account.');
      return;
    }

    if (data?.session) {
      await supabase.auth.signOut();
    }

    const params = new URLSearchParams({
      registered: '1',
      email,
    });
    window.location.href = `/login?${params.toString()}`;
  } catch (err) {
    showFormError(
      signUpErrorEl,
      err instanceof Error ? err.message : 'Unable to reach authentication service.',
    );
  } finally {
    if (regSubmitBtn) regSubmitBtn.disabled = false;
  }
});

async function loadCourseCatalog() {
  if (!regCoursesList) return;
  const res = await apiRequest('/api/auth/courses-catalog', { skipAuthRedirect: true });
  clearChildren(regCoursesList);
  const courses = res.data?.courses || [];
  for (const c of courses) {
    const label = el(
      'label',
      {
        style:
          'display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;',
      },
      [
        el('input', { type: 'checkbox', value: c.code }),
        el('span', { className: 'mono', text: c.code }),
        el('span', { text: `${c.title} (${c.level}L)` }),
      ],
    );
    regCoursesList.appendChild(label);
  }
}

function applyPostSignupState() {
  const params = new URLSearchParams(window.location.search);
  const prefilledEmail = params.get('email')?.trim() || '';
  const isRegistered = params.get('registered') === '1';

  if (prefilledEmail || isRegistered) {
    setAuthTab('signin');
  }

  const loginEmailInput = document.getElementById('login-email');
  if (loginEmailInput && prefilledEmail) {
    loginEmailInput.value = prefilledEmail;
  }

  const isDeleted = params.get('deleted') === '1';

  if (isDeleted) {
    showFeedback(
      'Your account has been permanently deleted.',
      false,
    );
    document.getElementById('auth-section')?.scrollIntoView({ behavior: 'auto' });
  }

  if (isRegistered) {
    showFeedback(
      'Your account has been created. Please check your email and verify your address before logging in.',
      false,
    );
    document.getElementById('auth-section')?.scrollIntoView({ behavior: 'auto' });
    document.getElementById('login-password')?.focus({ preventScroll: true });
  }
}

async function checkExistingSession() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return;
  }

  let me = await apiRequest('/api/auth/me', { skipAuthRedirect: true });
  if (!me.ok || !me.data?.user) {
    me = await exchangeSupabaseSession(session);
  }
  if (me.ok && me.data?.user) {
    redirectAfterAuth(me.data.user);
  }
}

const ROLE_PREVIEW_DATA = {
  student: {
    img: '/assets/images/hero-study-bot.jpg',
    alt: 'Friendly blue study assistant illustration for students',
    title: 'A calmer way to study for every level',
    desc: 'Choose Computer Engineering or Electrical Engineering when you sign up, then browse approved materials with a bright, easy-to-follow layout.',
    bullets: [
      'Browse lecture notes, slides, and approved past questions from 100L to 500L',
      'Preview documents directly in your browser or download them for offline study',
      'Save favorite materials to your Dashboard for quick revision before tests',
    ],
  },
  lecturer: {
    img: '/assets/images/ece-books.jpg',
    alt: 'Stacked engineering textbooks and study notes for lecturers',
    title: 'Share course materials without the mess',
    desc: 'Pick the courses you teach in your Profile and upload lecture notes, past questions, marking schemes, or results in one organized place.',
    bullets: [
      'Upload files directly to your assigned courses with clear course and level tags',
      'Review and approve pending past questions before students access them',
      'Keep marking schemes and results private to authorized academic staff',
    ],
  },
};

function initLandingInteractions() {
  const roleButtons = document.querySelectorAll('[data-role-preview]');
  const roleImg = document.getElementById('role-preview-img');
  const roleTitle = document.getElementById('role-preview-title');
  const roleDesc = document.getElementById('role-preview-desc');
  const roleList = document.getElementById('role-preview-list');

  for (const btn of roleButtons) {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-role-preview');
      const data = ROLE_PREVIEW_DATA[key];
      if (!data) return;

      for (const other of roleButtons) {
        const active = other === btn;
        other.classList.toggle('is-active', active);
        other.setAttribute('aria-selected', String(active));
      }

      if (roleImg) {
        roleImg.src = data.img;
        roleImg.alt = data.alt;
      }
      if (roleTitle) roleTitle.textContent = data.title;
      if (roleDesc) roleDesc.textContent = data.desc;
      if (roleList) {
        clearChildren(roleList);
        for (const item of data.bullets) {
          roleList.appendChild(el('li', { text: item }));
        }
      }
    });
  }

  const jumpButtons = document.querySelectorAll('[data-jump-auth]');
  for (const link of jumpButtons) {
    link.addEventListener('click', (event) => {
      const mode = link.getAttribute('data-jump-auth');
      if (mode === 'signin' || mode === 'register') {
        setAuthTab(mode);
      }
      const target = document.getElementById('auth-section');
      if (target) {
        event.preventDefault();
        const reduceMotion =
          window.matchMedia &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
        const focusTarget =
          mode === 'register'
            ? document.getElementById('reg-name')
            : document.getElementById('login-email');
        if (focusTarget) {
          setTimeout(() => focusTarget.focus({ preventScroll: true }), 420);
        }
      }
    });
  }
}

initThemeToggle();
initPasswordToggles();
initLandingInteractions();
renderSiteFooter(
  document.querySelector('.landing-page') || document.querySelector('.auth-page'),
  { variant: 'auth' },
);
initScrollAnimations();
applyPostSignupState();
Promise.allSettled([checkExistingSession(), loadCourseCatalog()]).finally(() => {
  hidePageSkeleton();
});
