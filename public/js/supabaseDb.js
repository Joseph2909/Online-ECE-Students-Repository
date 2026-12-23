import { supabase } from '/src/supabaseClient.js';
import { apiRequest } from './api.js';
import { materialFileUrl } from './dom.js';

export const STORAGE_BUCKET = 'app-files';
const SIGNED_URL_TTL_SECONDS = 3600;

async function getAuthenticatedSupabaseUser() {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    throw new Error('Authentication required. Please sign in again.');
  }
  return user;
}

export function isSupabaseStoragePath(storageKey) {
  if (!storageKey || typeof storageKey !== 'string') return false;
  return /^[0-9a-f-]{36}\//i.test(storageKey.trim());
}

function extractSafeExtension(fileName) {
  const parts = String(fileName || '').toLowerCase().split('.');
  const ext = parts.length > 1 ? parts.pop().replace(/[^a-z0-9]/g, '') : '';
  return ext || 'pdf';
}

function mapMaterialRow(row, currentUser, savedIds) {
  const role = currentUser?.role || 'student';
  const isOwner = row.user_id === currentUser?.authUserId;
  const isRestricted =
    row.content_type === 'marking_schemes' || row.content_type === 'results';

  const canManage =
    role === 'admin'
      ? !isRestricted
      : role === 'lecturer' && isOwner;

  const canDownload = !(role === 'admin' && isRestricted);
  const canSave =
    role === 'student' &&
    !isRestricted &&
    row.approval_status === 'approved' &&
    !row.is_hidden;

  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    courseCode: row.course_code,
    courseTitle: row.course_title,
    level: Number(row.level),
    semester: row.semester,
    session: row.session,
    contentType: row.content_type,
    uploaderId: row.user_id,
    uploaderName: row.uploader_name,
    uploadDate: row.created_at ? String(row.created_at).slice(0, 10) : '',
    approvalStatus: row.approval_status,
    isHidden: Boolean(row.is_hidden),
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSizeBytes: Number(row.file_size_bytes || 0),
    storageKey: row.storage_key,
    isSaved: savedIds.has(row.id),
    canManage,
    canDownload,
    canSave,
  };
}

export const ALLOWED_DEPARTMENTS = new Set([
  'Computer Engineering',
  'Electrical Engineering',
]);

export function normalizeChosenDepartment(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (ALLOWED_DEPARTMENTS.has(trimmed)) return trimmed;
  const lower = trimmed.toLowerCase();
  if (lower === 'computer' || lower === 'computer engineering') {
    return 'Computer Engineering';
  }
  if (lower === 'electrical' || lower === 'electrical engineering') {
    return 'Electrical Engineering';
  }
  return '';
}

export async function ensureUserProfile(expressUser) {
  try {
    const authUser = await getAuthenticatedSupabaseUser();
    const metaDepartment = normalizeChosenDepartment(
      authUser.user_metadata?.department,
    );
    const expressDepartment = normalizeChosenDepartment(expressUser?.department);

    const { data: existing, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('user_id', authUser.id)
      .maybeSingle();

    if (error) {
      return null;
    }

    if (existing) {
      const existingDepartment = normalizeChosenDepartment(existing.department);
      const preferredDepartment =
        metaDepartment || expressDepartment || existingDepartment;

      if (preferredDepartment && existing.department !== preferredDepartment) {
        const { data: updated } = await supabase
          .from('profiles')
          .update({ department: preferredDepartment })
          .eq('user_id', authUser.id)
          .select('*')
          .single();
        return updated || { ...existing, department: preferredDepartment };
      }

      return existing;
    }

    const selectedDepartment =
      metaDepartment || expressDepartment || '';

    const payload = {
      user_id: authUser.id,
      full_name: expressUser.fullName || authUser.email,
      email: expressUser.email || authUser.email,
      role: expressUser.role === 'lecturer' ? 'lecturer' : 'student',
      account_status: expressUser.accountStatus || 'approved',
      identifier: expressUser.identifier || '',
      department: selectedDepartment,
      level: expressUser.role === 'student' ? (expressUser.level || 300) : null,
      assigned_courses: Array.isArray(expressUser.assignedCourses)
        ? expressUser.assignedCourses
        : [],
    };

    const { data: inserted } = await supabase
      .from('profiles')
      .insert(payload)
      .select('*')
      .single();

    return inserted || null;
  } catch {
    return null;
  }
}

export async function updateLecturerCourses(assignedCourses) {
  const authUser = await getAuthenticatedSupabaseUser();
  const normalized = Array.from(
    new Set(assignedCourses.map((c) => String(c).trim().toUpperCase()).filter(Boolean)),
  );

  const { data, error } = await supabase
    .from('profiles')
    .update({ assigned_courses: normalized })
    .eq('user_id', authUser.id)
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not update taught courses in Supabase.');
  }

  const syncRes = await apiRequest('/api/profile/courses', {
    method: 'PATCH',
    body: { assignedCourses: normalized },
  });

  return {
    profile: data,
    user: syncRes.ok ? syncRes.data?.user : null,
    capabilities: syncRes.ok ? syncRes.data?.capabilities : null,
  };
}

export async function loadCourses() {
  const res = await apiRequest('/api/courses');
  if (!res.ok) {
    throw new Error(res.data?.error || 'Could not load department courses.');
  }
  return res.data?.courses || [];
}

export async function adminAddCourse({ code, title, level, semester }) {
  const res = await apiRequest('/api/admin/courses', {
    method: 'POST',
    body: {
      code,
      title,
      level: Number(level),
      semester,
    },
  });
  if (!res.ok || !res.data?.course) {
    throw new Error(res.data?.error || 'Could not add course.');
  }
  return res.data.course;
}

export async function adminDeleteCourse(code) {
  const res = await apiRequest(
    `/api/admin/courses/${encodeURIComponent(code)}`,
    { method: 'DELETE' },
  );
  if (!res.ok) {
    throw new Error(res.data?.error || 'Could not remove course.');
  }
  return res.data?.course || null;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadMaterials(filters = {}, user = null) {
  const authUser = await getAuthenticatedSupabaseUser();
  const role = user?.role || 'student';
  const currentUser = { ...user, authUserId: authUser.id };

  const hasUploaderId =
    typeof filters.uploaderId === 'string' && filters.uploaderId.trim().length > 0;
  const uploaderIdTrimmed = hasUploaderId ? filters.uploaderId.trim() : '';
  const uploaderIdIsUuid = hasUploaderId && UUID_REGEX.test(uploaderIdTrimmed);
  const uploaderNameFilter =
    typeof filters.uploaderName === 'string' && filters.uploaderName.trim().length > 0
      ? filters.uploaderName.trim().toLowerCase()
      : '';

  if (hasUploaderId && !uploaderIdIsUuid && !uploaderNameFilter) {
    return {
      materials: [],
      counts: {
        totalAccessible: 0,
        filteredCount: 0,
        myUploadsCount: 0,
        pendingPastQuestionsCount: 0,
        lectureNotes: 0,
        pastQuestions: 0,
        markingSchemes: 0,
        results: 0,
        savedCount: 0,
      },
    };
  }

  let savedIds = new Set();
  if (role === 'student') {
    const { data: savedRows, error: savedErr } = await supabase
      .from('saved_materials')
      .select('material_id')
      .eq('user_id', authUser.id);
    if (!savedErr && Array.isArray(savedRows)) {
      savedIds = new Set(savedRows.map((r) => r.material_id));
    }
  }

  let query = supabase
    .from('materials')
    .select('*')
    .order('created_at', { ascending: false });

  if (filters.scope === 'mine') {
    query = query.eq('user_id', authUser.id);
  }
  if (uploaderIdIsUuid) {
    query = query.eq('user_id', uploaderIdTrimmed);
  }
  if (role === 'student') {
    query = query
      .in('content_type', ['lecture_notes', 'past_questions'])
      .eq('approval_status', 'approved')
      .eq('is_hidden', false);
  }
  if (filters.level) {
    query = query.eq('level', Number(filters.level));
  }
  if (filters.semester) {
    query = query.eq('semester', filters.semester);
  }
  if (filters.contentType) {
    query = query.eq('content_type', filters.contentType);
  }
  if (filters.approvalStatus) {
    query = query.eq('approval_status', filters.approvalStatus);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message || 'Could not load materials from Supabase.');
  }

  let items = (data || []).map((row) => mapMaterialRow(row, currentUser, savedIds));

  if (hasUploaderId && !uploaderIdIsUuid && uploaderNameFilter) {
    items = items.filter(
      (item) => String(item.uploaderName || '').trim().toLowerCase() === uploaderNameFilter,
    );
  }

  if (filters.search) {
    const needle = filters.search.trim().toLowerCase();
    items = items.filter((item) => {
      const hay =
        `${item.title} ${item.courseCode} ${item.courseTitle} ${item.uploaderName} ${item.session}`.toLowerCase();
      return hay.includes(needle);
    });
  }

  const counts = {
    totalAccessible: items.length,
    filteredCount: items.length,
    myUploadsCount: items.filter((m) => m.userId === authUser.id).length,
    pendingPastQuestionsCount: items.filter(
      (m) =>
        m.contentType === 'past_questions' &&
        m.approvalStatus === 'pending' &&
        m.canManage,
    ).length,
    lectureNotes: items.filter((m) => m.contentType === 'lecture_notes').length,
    pastQuestions: items.filter((m) => m.contentType === 'past_questions').length,
    markingSchemes: items.filter((m) => m.contentType === 'marking_schemes').length,
    results: items.filter((m) => m.contentType === 'results').length,
    savedCount: savedIds.size,
  };

  return { materials: items, counts };
}

export async function createMaterial(
  { title, courseCode, courseTitle, level, semester, session, contentType, file },
  user,
) {
  const authUser = await getAuthenticatedSupabaseUser();

  // 1. Validate file signature, size (max 25 MB), and course permissions on the server
  const formData = new FormData();
  formData.append('courseCode', courseCode);
  formData.append('contentType', contentType);
  formData.append('file', file);

  const validateRes = await apiRequest('/api/files/validate', {
    method: 'POST',
    body: formData,
  });

  if (!validateRes.ok || !validateRes.data?.valid) {
    throw new Error(
      validateRes.data?.error ||
        'File validation failed. Check file format, size, and course scope.',
    );
  }

  const { fileName, mimeType, fileSizeBytes } = validateRes.data;

  // 2. Upload to private Supabase Storage bucket "app-files" under ${auth.uid()}/materials/${itemId}/${uuid}.${ext}
  const materialId = crypto.randomUUID();
  const fileUuid = crypto.randomUUID();
  const ext = extractSafeExtension(fileName);
  const storagePath = `${authUser.id}/materials/${materialId}/${fileUuid}.${ext}`;

  const { error: storageError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, file, {
      contentType: mimeType,
      upsert: false,
    });

  if (storageError) {
    throw new Error(
      storageError.message || 'Could not upload file to Supabase Storage.',
    );
  }

  // 3. Save material record + returned storage path in public.materials
  const approvalStatus =
    contentType === 'past_questions' ? 'pending' : 'approved';

  const { data, error } = await supabase
    .from('materials')
    .insert({
      id: materialId,
      user_id: authUser.id,
      title: title.trim(),
      course_code: courseCode.trim().toUpperCase(),
      course_title: courseTitle.trim(),
      level: Number(level),
      semester,
      session: (session || '2025/2026').trim(),
      content_type: contentType,
      uploader_name: user?.fullName || authUser.email,
      approval_status: approvalStatus,
      is_hidden: false,
      file_name: fileName,
      mime_type: mimeType,
      file_size_bytes: fileSizeBytes,
      storage_key: storagePath,
    })
    .select('*')
    .single();

  if (error) {
    // Clean up orphaned file from Storage if DB insert fails
    await supabase.storage.from(STORAGE_BUCKET).remove([storagePath]);
    throw new Error(error.message || 'Could not save material to Supabase.');
  }

  return mapMaterialRow(data, { ...user, authUserId: authUser.id }, new Set());
}

export async function getMaterialSignedUrl(material, mode = 'view') {
  if (!material?.storageKey) {
    throw new Error('Material has no stored file path.');
  }

  if (!isSupabaseStoragePath(material.storageKey)) {
    return materialFileUrl(material, mode);
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  const accessToken = session?.access_token || '';

  if (material.id && accessToken) {
    const res = await apiRequest('/api/materials/signed-url', {
      method: 'POST',
      skipAuthRedirect: true,
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: {
        materialId: material.id,
        mode,
        accessToken,
      },
    });

    if (res.ok && res.data?.signedUrl) {
      return res.data.signedUrl;
    }

    if (res.status !== 503) {
      throw new Error(
        res.data?.error || 'Could not generate a signed URL for this file.',
      );
    }
  }

  const options =
    mode === 'download' ? { download: material.fileName || true } : undefined;

  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(material.storageKey, SIGNED_URL_TTL_SECONDS, options);

  if (error || !data?.signedUrl) {
    throw new Error(
      error?.message || 'Could not generate a signed URL for this file.',
    );
  }

  return data.signedUrl;
}

export async function triggerMaterialDownload(material, buttonEl, onError) {
  const originalText = buttonEl?.textContent || 'Download';
  if (buttonEl) {
    buttonEl.disabled = true;
    buttonEl.textContent = 'Preparing...';
  }

  try {
    const signedUrl = await getMaterialSignedUrl(material, 'download');
    const link = document.createElement('a');
    link.href = signedUrl;
    link.download = material.fileName || 'document';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    link.remove();
  } catch (err) {
    if (typeof onError === 'function') {
      onError(
        err instanceof Error ? err.message : 'Could not download file.',
      );
    }
  } finally {
    if (buttonEl) {
      buttonEl.disabled = false;
      buttonEl.textContent = originalText;
    }
  }
}

export async function updateMaterial(id, patch, user) {
  const authUser = await getAuthenticatedSupabaseUser();
  const dbPatch = {};

  if (typeof patch.title === 'string' && patch.title.trim()) {
    dbPatch.title = patch.title.trim();
  }
  if (typeof patch.courseCode === 'string' && patch.courseCode.trim()) {
    dbPatch.course_code = patch.courseCode.trim().toUpperCase();
  }
  if (typeof patch.courseTitle === 'string' && patch.courseTitle.trim()) {
    dbPatch.course_title = patch.courseTitle.trim();
  }
  if (patch.level !== undefined) {
    dbPatch.level = Number(patch.level);
  }
  if (typeof patch.semester === 'string') {
    dbPatch.semester = patch.semester;
  }
  if (typeof patch.session === 'string' && patch.session.trim()) {
    dbPatch.session = patch.session.trim();
  }
  if (typeof patch.contentType === 'string') {
    dbPatch.content_type = patch.contentType;
  }
  if (typeof patch.approvalStatus === 'string') {
    dbPatch.approval_status = patch.approvalStatus;
  }
  if (typeof patch.isHidden === 'boolean') {
    dbPatch.is_hidden = patch.isHidden;
  }

  let query = supabase
    .from('materials')
    .update(dbPatch)
    .eq('id', id);

  if (user?.role !== 'admin') {
    query = query.eq('user_id', authUser.id);
  }

  const { data, error } = await query.select('*').single();

  if (error) {
    throw new Error(error.message || 'Could not update material in Supabase.');
  }

  return mapMaterialRow(data, { ...user, authUserId: authUser.id }, new Set());
}

export async function deleteMaterial(id, storageKey, user) {
  const authUser = await getAuthenticatedSupabaseUser();

  // 1. Remove file from Supabase Storage ("app-files") or legacy local store
  if (storageKey) {
    if (isSupabaseStoragePath(storageKey)) {
      const { error: storageError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .remove([storageKey]);
      if (storageError) {
        throw new Error(
          storageError.message || 'Could not delete file from Supabase Storage.',
        );
      }
    } else {
      await apiRequest(`/api/files?key=${encodeURIComponent(storageKey)}`, {
        method: 'DELETE',
        skipAuthRedirect: true,
      });
    }
  }

  // 2. Remove database reference from public.materials
  let query = supabase
    .from('materials')
    .delete()
    .eq('id', id);

  if (user?.role !== 'admin') {
    query = query.eq('user_id', authUser.id);
  }

  const { error } = await query;
  if (error) {
    throw new Error(error.message || 'Could not delete material from Supabase.');
  }
}

export async function loadSavedMaterials(user) {
  const authUser = await getAuthenticatedSupabaseUser();
  const { data, error } = await supabase
    .from('saved_materials')
    .select('id, material_id, created_at, materials(*)')
    .eq('user_id', authUser.id)
    .order('created_at', { ascending: false });

  if (error) {
    throw new Error(error.message || 'Could not load saved materials from Supabase.');
  }

  const currentUser = { ...user, authUserId: authUser.id };
  const savedSet = new Set((data || []).map((r) => r.material_id));

  return (data || [])
    .filter(
      (row) =>
        row.materials &&
        !row.materials.is_hidden &&
        row.materials.approval_status === 'approved' &&
        (row.materials.content_type === 'lecture_notes' ||
          row.materials.content_type === 'past_questions'),
    )
    .map((row) => mapMaterialRow(row.materials, currentUser, savedSet));
}

export async function saveMaterialBookmark(materialId) {
  const authUser = await getAuthenticatedSupabaseUser();
  const { data, error } = await supabase
    .from('saved_materials')
    .upsert(
      { user_id: authUser.id, material_id: materialId },
      { onConflict: 'user_id,material_id' },
    )
    .select('*')
    .single();

  if (error) {
    throw new Error(error.message || 'Could not save material to dashboard.');
  }
  return data;
}

export async function removeSavedBookmark(materialId) {
  const authUser = await getAuthenticatedSupabaseUser();
  const { error } = await supabase
    .from('saved_materials')
    .delete()
    .eq('user_id', authUser.id)
    .eq('material_id', materialId);

  if (error) {
    throw new Error(error.message || 'Could not remove material from dashboard.');
  }
}
