export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === undefined || value === null) continue;
    if (key === 'className') {
      node.className = value;
    } else if (key === 'text') {
      node.textContent = String(value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'disabled') {
      node.disabled = Boolean(value);
    } else if (key === 'checked') {
      node.checked = Boolean(value);
    } else if (key === 'hidden') {
      node.hidden = Boolean(value);
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

export function clearChildren(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function roleLabel(role) {
  switch (role) {
    case 'student':
      return 'Student';
    case 'lecturer':
      return 'Lecturer';
    case 'admin':
      return 'Admin';
    default:
      return String(role || '');
  }
}

export function contentTypeLabel(contentType) {
  switch (contentType) {
    case 'lecture_notes':
      return 'Lecture Notes & Slides';
    case 'past_questions':
      return 'Past Questions';
    case 'marking_schemes':
      return 'Marking Schemes';
    case 'results':
      return 'Results';
    default:
      return String(contentType || '');
  }
}

export function approvalLabel(status) {
  switch (status) {
    case 'approved':
      return 'Approved';
    case 'pending':
      return 'Pending Review';
    case 'rejected':
      return 'Rejected';
    default:
      return String(status || '');
  }
}

export function approvalStateClass(status) {
  switch (status) {
    case 'approved':
      return 'state-ok';
    case 'pending':
      return 'state-warn';
    case 'rejected':
      return 'state-danger';
    default:
      return 'state-muted';
  }
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function materialFileUrl(material, mode = 'view') {
  const safeMode = mode === 'download' ? 'download' : 'view';
  if (material?.storageKey) {
    const params = new URLSearchParams({
      key: material.storageKey,
      name: material.fileName || 'document.pdf',
      mime: material.mimeType || 'application/pdf',
    });
    return `/api/files/${safeMode}?${params.toString()}`;
  }
  return `/api/materials/${encodeURIComponent(material.id)}/${safeMode}`;
}
