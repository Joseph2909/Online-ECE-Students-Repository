export async function apiRequest(url, options = {}) {
  const { skipAuthRedirect = false, headers = {}, body, ...rest } = options;

  const requestHeaders = {
    'X-Requested-With': 'XMLHttpRequest',
    ...headers,
  };

  let serializedBody = body;
  if (body && typeof body === 'object' && !(body instanceof FormData)) {
    requestHeaders['Content-Type'] = 'application/json';
    serializedBody = JSON.stringify(body);
  }

  const response = await fetch(url, {
    credentials: 'same-origin',
    headers: requestHeaders,
    body: serializedBody,
    ...rest,
  });

  if (response.status === 401 && !skipAuthRedirect) {
    window.location.href = '/login.html';
    throw new Error('Authentication required');
  }

  let data = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  }

  if (
    response.status === 403 &&
    !skipAuthRedirect &&
    (data?.accountStatus === 'pending' || data?.accountStatus === 'rejected')
  ) {
    window.location.href = '/pending.html';
    throw new Error(data.error || 'Account pending approval');
  }

  return {
    ok: response.ok,
    status: response.status,
    data,
  };
}
