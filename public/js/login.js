import { apiRequest } from './api.js';
import { clearChildren, el, roleLabel } from './dom.js';

const tabSignIn = document.getElementById('tab-signin');
const tabRegister = document.getElementById('tab-register');
const formSignIn = document.getElementById('signin-form');
const formRegister = document.getElementById('register-form');
const authFeedback = document.getElementById('auth-feedback');
const demoContainer = document.getElementById('demo-accounts-list');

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

function clearFeedback() {
  if (!authFeedback) return;
  authFeedback.hidden = true;
  authFeedback.textContent = '';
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
      ? 'IUO/ENG/ECE/24/019'
      : 'IUO/STAFF/ECE/044';
  }
  if (regRoleNote) {
    regRoleNote.textContent = isStudent
      ? 'Only @iuokada.edu.ng addresses are accepted. Student accounts get immediate access.'
      : 'Only @iuokada.edu.ng addresses are accepted. Lecturer accounts start as Pending until approved by the department admin.';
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

formSignIn?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFeedback();
  const email = document.getElementById('login-email')?.value || '';
  const password = document.getElementById('login-password')?.value || '';

  const res = await apiRequest('/api/auth/login', {
    method: 'POST',
    skipAuthRedirect: true,
    body: { email, password, role: signInRole },
  });

  if (!res.ok || !res.data?.user) {
    showFeedback(res.data?.error || 'Sign in failed.');
    return;
  }

  redirectAfterAuth(res.data.user);
});

formRegister?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearFeedback();
  const fullName = document.getElementById('reg-name')?.value || '';
  const email = document.getElementById('reg-email')?.value || '';
  const identifier = regIdInput?.value || '';
  const level = Number(document.getElementById('reg-level')?.value || 300);
  const password = document.getElementById('reg-password')?.value || '';

  const assignedCourses = [];
  if (signUpRole === 'lecturer' && regCoursesList) {
    const checkboxes = regCoursesList.querySelectorAll('input[type="checkbox"]:checked');
    for (const box of checkboxes) {
      assignedCourses.push(box.value);
    }
  }

  const res = await apiRequest('/api/auth/register', {
    method: 'POST',
    skipAuthRedirect: true,
    body: {
      role: signUpRole,
      fullName,
      email,
      identifier,
      level: signUpRole === 'student' ? level : undefined,
      assignedCourses: signUpRole === 'lecturer' ? assignedCourses : undefined,
      password,
    },
  });

  if (!res.ok || !res.data?.user) {
    showFeedback(res.data?.error || 'Could not create account.');
    return;
  }

  redirectAfterAuth(res.data.user);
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

async function loadDemoAccounts() {
  if (!demoContainer) return;
  const res = await apiRequest('/api/auth/demo-accounts', { skipAuthRedirect: true });
  clearChildren(demoContainer);

  if (!res.ok || !Array.isArray(res.data?.accounts) || res.data.accounts.length === 0) {
    demoContainer.appendChild(
      el('div', { className: 'empty-state', text: 'No demo accounts available.' }),
    );
    return;
  }

  for (const account of res.data.accounts) {
    const scopeText =
      account.role === 'student'
        ? `${account.identifier} · ${account.level} Level`
        : `${account.identifier} · Courses: ${account.assignedCourses.join(', ')}`;

    const row = el('div', { className: 'demo-item' }, [
      el('div', {}, [
        el('div', { className: 'demo-role', text: roleLabel(account.role) }),
        el('div', { className: 'demo-name', text: account.fullName }),
        el('div', { className: 'demo-detail mono', text: scopeText }),
      ]),
      el('button', {
        type: 'button',
        className: 'btn btn-primary btn-sm',
        text: `Sign in as ${roleLabel(account.role)}`,
        onClick: async () => {
          clearFeedback();
          const demoRes = await apiRequest('/api/auth/demo', {
            method: 'POST',
            skipAuthRedirect: true,
            body: { accountId: account.id },
          });
          if (!demoRes.ok || !demoRes.data?.user) {
            showFeedback(demoRes.data?.error || 'Demo sign in failed.');
            return;
          }
          redirectAfterAuth(demoRes.data.user);
        },
      }),
    ]);

    demoContainer.appendChild(row);
  }
}

async function checkExistingSession() {
  const me = await apiRequest('/api/auth/me', { skipAuthRedirect: true });
  if (me.ok && me.data?.user) {
    redirectAfterAuth(me.data.user);
  }
}

checkExistingSession();
loadCourseCatalog();
loadDemoAccounts();
