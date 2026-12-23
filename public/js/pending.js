import { supabase } from '/src/supabaseClient.js';
import { apiRequest } from './api.js';
import { clearChildren, el } from './dom.js';
import {
  hidePageSkeleton,
  initScrollAnimations,
  initThemeToggle,
  openSignOutConfirmModal,
  renderSiteFooter,
} from './theme.js';

const headingEl = document.getElementById('status-heading');
const noticeEl = document.getElementById('status-notice');
const detailsEl = document.getElementById('status-details');
const refreshBtn = document.getElementById('status-refresh-btn');
const signoutBtn = document.getElementById('status-signout-btn');

async function loadAccountStatus() {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    window.location.href = '/login';
    return;
  }

  let res = await apiRequest('/api/auth/me', { skipAuthRedirect: true });
  if (!res.ok || !res.data?.user) {
    res = await apiRequest('/api/auth/supabase-session', {
      method: 'POST',
      skipAuthRedirect: true,
      body: { accessToken: session.access_token },
    });
  }

  if (!res.ok || !res.data?.user) {
    window.location.href = '/login';
    return;
  }

  const user = res.data.user;

  if (user.accountStatus === 'approved') {
    window.location.href = '/dashboard.html';
    return;
  }

  if (detailsEl) {
    clearChildren(detailsEl);
    const items = [
      { label: 'Full Name', value: user.fullName },
      { label: 'Department', value: user.department || 'Electrical & Computer Engineering' },
      { label: 'Email', value: user.email, mono: true },
      { label: 'Staff ID', value: user.identifier, mono: true },
      {
        label: 'Requested Courses',
        value: user.assignedCourses?.length
          ? user.assignedCourses.join(', ')
          : 'None selected',
        mono: true,
      },
    ];
    for (const item of items) {
      detailsEl.appendChild(
        el('div', {}, [
          el('div', { className: 'kv-label', text: item.label }),
          el('div', {
            className: `kv-value${item.mono ? ' mono' : ''}`,
            text: item.value,
          }),
        ]),
      );
    }
  }

  if (user.accountStatus === 'rejected') {
    if (headingEl) headingEl.textContent = 'Lecturer Account Declined';
    if (noticeEl) {
      noticeEl.className = 'notice notice-error';
      noticeEl.textContent =
        user.rejectionReason ||
        'Your lecturer account application was declined by the department administrator.';
    }
    if (refreshBtn) refreshBtn.hidden = true;
    return;
  }

  if (headingEl) headingEl.textContent = 'Lecturer Account Pending Approval';
  if (noticeEl) {
    noticeEl.className = 'notice notice-accent';
    noticeEl.textContent =
      'Your lecturer registration has been received and is awaiting approval from the department administrator. Repository features remain locked until approved.';
  }
  if (refreshBtn) refreshBtn.hidden = false;
}

refreshBtn?.addEventListener('click', loadAccountStatus);
signoutBtn?.addEventListener('click', async () => {
  const confirmed = await openSignOutConfirmModal();
  if (!confirmed) return;
  await Promise.all([
    supabase.auth.signOut(),
    apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }),
  ]);
  window.location.href = '/login';
});

initThemeToggle();
renderSiteFooter(document.querySelector('.auth-page'), { variant: 'auth' });
initScrollAnimations();
loadAccountStatus().finally(() => {
  hidePageSkeleton();
});
