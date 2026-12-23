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
      : 'Use your @iuokada.edu.ng email address. Lecturer accounts start as Pending until approved by an administrator.';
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
  }

  if (isRegistered) {
    showFeedback(
      'Your account has been created. Please check your email and verify your address before logging in.',
      false,
    );
    document.getElementById('login-password')?.focus();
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

initThemeToggle();
initPasswordToggles();
renderSiteFooter(document.querySelector('.auth-page'), { variant: 'auth' });
initScrollAnimations();
applyPostSignupState();
Promise.allSettled([checkExistingSession(), loadCourseCatalog()]).finally(() => {
  hidePageSkeleton();
});
