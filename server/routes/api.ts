import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import multer from 'multer';
import {
  clearSessionCookie,
  requireAdmin,
  requireApprovedAccount,
  requireAuth,
  requireSameOrigin,
  setSessionCookie,
  type AuthenticatedRequest,
} from '../middleware/auth.ts';
import {
  canDownloadMaterial,
  canManageMaterial,
  canSaveMaterial,
  canUploadToCourse,
  canViewMaterial,
  getRoleCapabilities,
} from '../middleware/permissions.ts';
import { auditService } from '../services/auditService.ts';
import { authService, signSessionToken } from '../services/authService.ts';
import { courseService } from '../services/courseService.ts';
import { materialService } from '../services/materialService.ts';
import { storageService } from '../services/storageService.ts';
import {
  SUPABASE_PUBLIC_KEY,
  SUPABASE_URL,
  supabase,
} from '../../src/supabaseClient.js';
import { buildSamplePdfBuffer } from '../data/pdfGenerator.ts';
import {
  MAX_UPLOAD_BYTES,
  validateUploadedFile,
} from '../utils/fileValidator.ts';
import type {
  ApprovalStatus,
  AuditCategory,
  ContentType,
  Level,
  MaterialRecord,
  PublicUser,
  Semester,
} from '../types.ts';

const VALID_LEVELS = new Set<number>([100, 200, 300, 400, 500]);
const VALID_SEMESTERS = new Set<string>(['First', 'Second']);
const VALID_CONTENT_TYPES = new Set<string>([
  'lecture_notes',
  'past_questions',
  'marking_schemes',
  'results',
]);
const VALID_STATUSES = new Set<string>(['pending', 'approved', 'rejected']);

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

function handleSingleFileUpload(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!req.is('multipart/form-data')) {
    next();
    return;
  }
  uploadMiddleware.single('file')(req, res, (err: unknown) => {
    if (err) {
      const msg =
        err instanceof Error ? err.message : 'Invalid file upload request.';
      res.status(400).json({ error: msg });
      return;
    }
    next();
  });
}

function sendUnauthorizedOrForbidden(
  res: Response,
  status: number,
  message: string,
): void {
  res.status(status).json({ error: message });
}

function isRestrictedAssessment(contentType: ContentType): boolean {
  return contentType === 'marking_schemes' || contentType === 'results';
}

async function logRestrictedMaterialEvent(
  user: PublicUser,
  material: MaterialRecord,
  accessMode: 'metadata' | 'view' | 'download' | 'upload' | 'update' | 'delete',
  allowed: boolean,
  note?: string,
): Promise<void> {
  if (!isRestrictedAssessment(material.contentType)) {
    return;
  }
  const prefix =
    material.contentType === 'marking_schemes' ? 'marking_scheme' : 'results';
  let action:
    | 'marking_scheme_viewed'
    | 'marking_scheme_downloaded'
    | 'marking_scheme_uploaded'
    | 'marking_scheme_updated'
    | 'results_viewed'
    | 'results_downloaded'
    | 'results_uploaded'
    | 'results_updated'
    | 'restricted_access_denied';

  if (!allowed) {
    action = 'restricted_access_denied';
  } else if (accessMode === 'download') {
    action = `${prefix}_downloaded`;
  } else if (accessMode === 'upload') {
    action = `${prefix}_uploaded`;
  } else if (accessMode === 'update') {
    action = `${prefix}_updated`;
  } else {
    action = `${prefix}_viewed`;
  }

  const label = `${material.courseCode} — ${material.title}`;
  const details = allowed
    ? `${user.role} (${user.fullName}) ${accessMode === 'metadata' ? 'accessed details for' : accessMode === 'view' ? 'viewed' : accessMode === 'download' ? 'downloaded' : accessMode === 'upload' ? 'uploaded' : 'updated'} ${material.contentType.replace('_', ' ')}.`
    : `Blocked ${user.role} (${user.fullName}) from ${accessMode} on ${material.contentType.replace('_', ' ')}: ${note || 'Permission denied.'}`;

  await auditService.recordEvent({
    actorId: user.id,
    actorName: user.fullName,
    actorRole: user.role,
    action,
    category: 'restricted_access',
    targetType: 'material',
    targetId: material.id,
    targetLabel: label,
    details,
  });
}

export function createApiRouter(): Router {
  const router = Router();

  /* ----------------------------- Auth Routes ----------------------------- */

  router.get('/auth/demo-accounts', async (_req, res, next) => {
    try {
      const accounts = await authService.listDemoAccounts();
      res.json({ accounts });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/demo', requireSameOrigin, async (req, res, next) => {
    try {
      const accountId =
        typeof req.body?.accountId === 'string' ? req.body.accountId.trim() : '';
      if (!accountId) {
        res.status(400).json({ error: 'Demo accountId is required.' });
        return;
      }
      const user = await authService.loginDemoAccount(accountId);
      if (!user) {
        res.status(404).json({ error: 'Demo account not found.' });
        return;
      }
      const token = signSessionToken(user);
      setSessionCookie(res, token);
      res.json({ user, capabilities: getRoleCapabilities(user) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/auth/courses-catalog', async (_req, res, next) => {
    try {
      const allCourses = await courseService.listCourses();
      res.json({
        courses: allCourses.map(({ code, title, level, semester }) => ({
          code,
          title,
          level,
          semester,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/login', requireSameOrigin, async (req, res, next) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const rawRole = typeof req.body?.role === 'string' ? req.body.role : undefined;
      const preferredRole =
        rawRole === 'student' || rawRole === 'lecturer' ? rawRole : undefined;

      if (!email.trim() || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const result = await authService.loginWithPassword(email, password, preferredRole);
      if (result.error || !result.user) {
        res
          .status(result.statusCode || 401)
          .json({ error: result.error ?? 'Invalid email or password.' });
        return;
      }

      const token = signSessionToken(result.user);
      setSessionCookie(res, token);
      res.json({ user: result.user, capabilities: getRoleCapabilities(result.user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/supabase-session', requireSameOrigin, async (req, res, next) => {
    try {
      const accessToken =
        typeof req.body?.accessToken === 'string' ? req.body.accessToken.trim() : '';
      if (!accessToken) {
        res.status(400).json({ error: 'Supabase access token is required.' });
        return;
      }

      const { data, error } = await supabase.auth.getUser(accessToken);
      if (error || !data?.user?.email) {
        res.status(401).json({
          error: error?.message || 'Could not verify Supabase session.',
        });
        return;
      }

      const meta = (data.user.user_metadata || {}) as Record<string, unknown>;
      const rawRole =
        typeof meta.role === 'string'
          ? meta.role
          : typeof req.body?.role === 'string'
            ? req.body.role
            : 'student';
      const role: 'student' | 'lecturer' =
        rawRole === 'lecturer' ? 'lecturer' : 'student';

      const fullName =
        typeof meta.full_name === 'string'
          ? meta.full_name
          : typeof req.body?.fullName === 'string'
            ? req.body.fullName
            : undefined;
      const identifier =
        typeof meta.identifier === 'string'
          ? meta.identifier
          : typeof req.body?.identifier === 'string'
            ? req.body.identifier
            : undefined;
      const department =
        typeof meta.department === 'string'
          ? meta.department
          : typeof req.body?.department === 'string'
            ? req.body.department
            : undefined;
      const rawLevel = Number(meta.level ?? req.body?.level);
      const level = VALID_LEVELS.has(rawLevel) ? (rawLevel as Level) : 300;
      const assignedCourses = Array.isArray(meta.assigned_courses)
        ? meta.assigned_courses.map((c) => String(c))
        : Array.isArray(req.body?.assignedCourses)
          ? req.body.assignedCourses.map((c: unknown) => String(c))
          : [];

      const result = await authService.loginOrCreateSupabaseUser({
        email: data.user.email,
        fullName,
        role,
        identifier,
        department,
        level,
        assignedCourses,
      });

      if (result.error || !result.user) {
        res
          .status(result.statusCode || 400)
          .json({ error: result.error || 'Could not establish session.' });
        return;
      }

      const token = signSessionToken(result.user);
      setSessionCookie(res, token);
      res.json({ user: result.user, capabilities: getRoleCapabilities(result.user) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/register', requireSameOrigin, async (req, res, next) => {
    try {
      const rawRole = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
      if (rawRole !== 'student' && rawRole !== 'lecturer') {
        res.status(400).json({
          error: 'Role must be either Student or Lecturer.',
        });
        return;
      }

      const fullName =
        typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const identifier =
        typeof req.body?.identifier === 'string' ? req.body.identifier.trim() : '';
      const rawLevel = Number(req.body?.level);
      const assignedCourses = Array.isArray(req.body?.assignedCourses)
        ? req.body.assignedCourses.map((c: unknown) => String(c))
        : [];

      if (!fullName || !email || password.length < 6 || !identifier) {
        res.status(400).json({
          error:
            'Full name, @iuokada.edu.ng email, ID number, and a password of at least 6 characters are required.',
        });
        return;
      }

      if (!authService.isInstitutionalEmail(email)) {
        res.status(400).json({
          error: 'Only email addresses ending in @iuokada.edu.ng are accepted.',
        });
        return;
      }

      if (rawRole === 'student' && !VALID_LEVELS.has(rawLevel)) {
        res.status(400).json({ error: 'Level must be 100, 200, 300, 400, or 500.' });
        return;
      }

      const department =
        typeof req.body?.department === 'string'
          ? req.body.department.trim()
          : undefined;

      const result = await authService.registerAccount({
        role: rawRole,
        fullName,
        email,
        password,
        identifier,
        department,
        level: rawRole === 'student' ? (rawLevel as Level) : null,
        assignedCourses: rawRole === 'lecturer' ? assignedCourses : [],
      });

      if (result.error || !result.user) {
        res
          .status(result.statusCode || 409)
          .json({ error: result.error ?? 'Could not register account.' });
        return;
      }

      const token = signSessionToken(result.user);
      setSessionCookie(res, token);
      res.status(201).json({
        user: result.user,
        capabilities: getRoleCapabilities(result.user),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/auth/logout', requireSameOrigin, (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    res.json({
      user,
      capabilities: getRoleCapabilities(user),
    });
  });

  async function collectUserStoragePaths(
    client: SupabaseClient,
    prefix: string,
    depth = 0,
  ): Promise<string[]> {
    if (depth > 4) return [];
    const { data, error } = await client.storage
      .from('app-files')
      .list(prefix, { limit: 100 });
    if (error || !Array.isArray(data)) {
      return [];
    }

    const paths: string[] = [];
    for (const entry of data) {
      if (!entry?.name || entry.name === '.emptyFolderPlaceholder') continue;
      const fullPath = `${prefix}/${entry.name}`;
      if (entry.id) {
        paths.push(fullPath);
      } else {
        const nested = await collectUserStoragePaths(client, fullPath, depth + 1);
        paths.push(...nested);
      }
    }
    return paths;
  }

  async function removeUserStorageFiles(
    client: SupabaseClient,
    userId: string,
  ): Promise<number> {
    const ownedPrefix = `${userId}/`;
    const keySet = new Set<string>();

    const { data: userMaterials, error: matQueryErr } = await client
      .from('materials')
      .select('storage_key')
      .eq('user_id', userId);

    if (!matQueryErr && Array.isArray(userMaterials)) {
      for (const row of userMaterials) {
        const key =
          typeof row?.storage_key === 'string' ? row.storage_key.trim() : '';
        if (key && key.startsWith(ownedPrefix)) {
          keySet.add(key);
        }
      }
    }

    const listedPaths = await collectUserStoragePaths(client, userId);
    for (const p of listedPaths) {
      if (p.startsWith(ownedPrefix)) {
        keySet.add(p);
      }
    }

    const allPaths = Array.from(keySet);
    let removedCount = 0;
    for (let i = 0; i < allPaths.length; i += 100) {
      const batch = allPaths.slice(i, i + 100);
      const { error } = await client.storage.from('app-files').remove(batch);
      if (error) {
        throw new Error(
          `Could not remove uploaded files from Supabase Storage: ${error.message}`,
        );
      }
      removedCount += batch.length;
    }

    return removedCount;
  }

  router.delete(
    '/auth/account',
    requireAuth,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        if (user.role === 'admin' || user.id === 'user-admin-env') {
          res.status(403).json({
            error: 'The departmental administrator account cannot be deleted from here.',
          });
          return;
        }

        if (req.body?.confirmed !== true) {
          res.status(400).json({
            error: 'Account deletion must be confirmed before proceeding.',
          });
          return;
        }

        const authHeader = req.get('authorization') || '';
        const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
          ? authHeader.slice(7).trim()
          : '';
        const accessToken =
          bearerToken ||
          (typeof req.body?.accessToken === 'string'
            ? req.body.accessToken.trim()
            : '');

        if (!accessToken) {
          res.status(401).json({
            error:
              'Your Supabase sign-in session is missing or expired. Please sign out, sign back in, and try deleting your account again.',
          });
          return;
        }

        const { data: verifiedData, error: verifyErr } =
          await supabase.auth.getUser(accessToken);
        const verifiedUser = verifiedData?.user;
        if (
          verifyErr ||
          !verifiedUser ||
          !verifiedUser.email ||
          verifiedUser.email.toLowerCase() !== user.email.toLowerCase()
        ) {
          res.status(403).json({
            error: 'Session verification failed for account deletion.',
          });
          return;
        }

        const serviceKey = (
          process.env.SUPABASE_SERVICE_ROLE_KEY ||
          process.env.SUPABASE_SECRET_KEY ||
          ''
        ).trim();
        const rawSupabaseUrl = (process.env.SUPABASE_URL || SUPABASE_URL).trim();
        const supabaseUrl = rawSupabaseUrl
          .replace(/\/rest\/v1\/?$/i, '')
          .replace(/\/+$/, '');
        const supabasePublicKey = (
          process.env.SUPABASE_ANON_KEY || SUPABASE_PUBLIC_KEY
        ).trim();

        let authDeleted = false;
        let storageFilesRemoved = 0;

        if (serviceKey) {
          const sbAdmin = createClient(supabaseUrl, serviceKey, {
            auth: { persistSession: false, autoRefreshToken: false },
          });

          try {
            storageFilesRemoved = await removeUserStorageFiles(
              sbAdmin,
              verifiedUser.id,
            );
          } catch (storageErr) {
            console.warn(
              '[auth/account] Storage cleanup warning:',
              storageErr instanceof Error ? storageErr.message : storageErr,
            );
          }

          // Best-effort explicit cleanup (PostgreSQL ON DELETE CASCADE on auth.users handles all three tables even if service_role lacks direct table DELETE grants)
          await sbAdmin
            .from('saved_materials')
            .delete()
            .eq('user_id', verifiedUser.id);
          await sbAdmin
            .from('materials')
            .delete()
            .eq('user_id', verifiedUser.id);
          await sbAdmin
            .from('profiles')
            .delete()
            .eq('user_id', verifiedUser.id);

          const { error: deleteAuthErr } =
            await sbAdmin.auth.admin.deleteUser(verifiedUser.id);
          if (deleteAuthErr) {
            console.error(
              '[auth/account] Supabase Auth delete failed:',
              deleteAuthErr.message,
            );
            res.status(500).json({
              error: `Supabase Auth could not delete the login account: ${deleteAuthErr.message}`,
            });
            return;
          }

          authDeleted = true;
        } else {
          // Fallback: use the caller's own verified JWT with the security-definer RPC delete_my_account()
          const sbUser = createClient(supabaseUrl, supabasePublicKey, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
              headers: {
                Authorization: `Bearer ${accessToken}`,
              },
            },
          });

          // Verify RPC exists before deleting storage files so we never leave half-deleted state
          const { error: rpcErr } = await sbUser.rpc('delete_my_account');
          if (rpcErr) {
            console.warn(
              '[auth/account] Complete Supabase deletion unavailable:',
              rpcErr.message,
            );
            res.status(503).json({
              error:
                'Permanent account deletion is not yet enabled on Supabase. Add SUPABASE_SERVICE_ROLE_KEY in your server environment variables (or run the updated supabase/schema.sql in Supabase SQL Editor), then try again.',
            });
            return;
          }

          try {
            storageFilesRemoved = await removeUserStorageFiles(
              sbUser,
              verifiedUser.id,
            );
          } catch (storageErr) {
            console.warn(
              '[auth/account] Storage cleanup warning after RPC deletion:',
              storageErr instanceof Error ? storageErr.message : storageErr,
            );
          }

          authDeleted = true;
        }

        const removed = await authService.deleteOwnAccount(user.id);
        await auditService.recordEvent({
          actorId: 'deleted-user',
          actorName: 'Deleted User',
          actorRole: user.role,
          action: 'account_deleted',
          category: 'deletion',
          targetType: 'lecturer',
          targetId: 'deleted-user',
          targetLabel: `${user.role} account deleted`,
          details: `User permanently deleted their ${user.role} account, profile, records, and ${storageFilesRemoved} stored file(s) from Supabase.`,
        });

        clearSessionCookie(res);
        res.json({
          deleted: true,
          localRemoved: Boolean(removed),
          authDeleted,
          storageFilesRemoved,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /* --------------------------- Admin Lecturer Review --------------------- */

  router.get(
    '/admin/lecturers',
    requireAuth,
    requireApprovedAccount,
    requireAdmin,
    async (_req, res, next) => {
      try {
        const [lecturers, allMaterials] = await Promise.all([
          authService.listLecturerAccounts(),
          materialService.listAllMaterials(),
        ]);
        const order = { pending: 0, rejected: 1, approved: 2 };
        lecturers.sort(
          (a, b) =>
            (order[a.accountStatus] ?? 3) - (order[b.accountStatus] ?? 3),
        );

        const enriched = lecturers.map((lec) => ({
          ...lec,
          uploadCount: allMaterials.filter((m) => m.uploaderId === lec.id).length,
        }));

        res.json({ lecturers: enriched });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/admin/lecturers/:userId',
    requireAuth,
    requireApprovedAccount,
    requireAdmin,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const adminUser = req.user!;
        const userId = String(req.params.userId || '');
        const accountStatus = req.body?.accountStatus;
        if (accountStatus !== 'approved' && accountStatus !== 'rejected') {
          res.status(400).json({
            error: 'accountStatus must be either approved or rejected.',
          });
          return;
        }
        const rejectionReason =
          typeof req.body?.rejectionReason === 'string'
            ? req.body.rejectionReason
            : null;
        const assignedCourses = Array.isArray(req.body?.assignedCourses)
          ? req.body.assignedCourses.map((c: unknown) => String(c))
          : undefined;

        const updated = await authService.reviewLecturerAccount(userId, {
          accountStatus,
          rejectionReason,
          assignedCourses,
        });
        if (!updated) {
          res.status(404).json({ error: 'Lecturer account not found.' });
          return;
        }

        await auditService.recordEvent({
          actorId: adminUser.id,
          actorName: adminUser.fullName,
          actorRole: adminUser.role,
          action:
            accountStatus === 'approved'
              ? 'lecturer_approved'
              : 'lecturer_rejected',
          category: 'approval',
          targetType: 'lecturer',
          targetId: updated.id,
          targetLabel: `${updated.fullName} (${updated.email})`,
          details:
            accountStatus === 'approved'
              ? `Approved lecturer account (${updated.identifier}).`
              : `Rejected lecturer account: ${updated.rejectionReason || 'Declined by administrator.'}`,
        });

        res.json({ lecturer: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/admin/lecturers/:userId',
    requireAuth,
    requireApprovedAccount,
    requireAdmin,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const adminUser = req.user!;
        const userId = String(req.params.userId || '');
        const removed = await authService.deleteLecturerAccount(userId);
        if (!removed) {
          res.status(404).json({ error: 'Lecturer account not found.' });
          return;
        }

        await auditService.recordEvent({
          actorId: adminUser.id,
          actorName: adminUser.fullName,
          actorRole: adminUser.role,
          action: 'lecturer_deleted',
          category: 'deletion',
          targetType: 'lecturer',
          targetId: removed.id,
          targetLabel: `${removed.fullName} (${removed.email})`,
          details:
            'Deleted lecturer account and revoked access immediately; uploaded files retained and labelled "former lecturer".',
        });

        res.json({ deleted: true, lecturer: removed });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/admin/audit-logs',
    requireAuth,
    requireApprovedAccount,
    requireAdmin,
    async (req, res, next) => {
      try {
        const rawCat =
          typeof req.query.category === 'string' ? req.query.category : '';
        const category: AuditCategory | null =
          rawCat === 'approval' ||
          rawCat === 'deletion' ||
          rawCat === 'restricted_access'
            ? rawCat
            : null;
        const search =
          typeof req.query.search === 'string' ? req.query.search : '';

        const logs = await auditService.listEvents({ category, search });
        res.json({ events: logs });
      } catch (err) {
        next(err);
      }
    },
  );

  /* --------------------------- Course Routes ----------------------------- */

  router.get(
    '/courses',
    requireAuth,
    requireApprovedAccount,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const allCourses = await courseService.listCourses();
        const courses = allCourses.map((course) => ({
          ...course,
          isAssignedToUser:
            user.role === 'lecturer' && user.assignedCourses.includes(course.code),
        }));
        res.json({ courses });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/admin/courses',
    requireAuth,
    requireApprovedAccount,
    requireAdmin,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const adminUser = req.user!;
        const code = typeof req.body?.code === 'string' ? req.body.code : '';
        const title = typeof req.body?.title === 'string' ? req.body.title : '';
        const rawLevel = Number(req.body?.level);
        const semester =
          typeof req.body?.semester === 'string' ? req.body.semester : '';

        if (!VALID_LEVELS.has(rawLevel)) {
          res.status(400).json({ error: 'Level must be 100, 200, 300, 400, or 500.' });
          return;
        }
        if (!VALID_SEMESTERS.has(semester)) {
          res.status(400).json({ error: 'Semester must be First or Second.' });
          return;
        }

        const result = await courseService.createCourse({
          code,
          title,
          level: rawLevel as Level,
          semester: semester as Semester,
        });

        if (result.error || !result.course) {
          res
            .status(result.statusCode || 400)
            .json({ error: result.error || 'Could not create course.' });
          return;
        }

        await auditService.recordEvent({
          actorId: adminUser.id,
          actorName: adminUser.fullName,
          actorRole: adminUser.role,
          action: 'course_added',
          category: 'approval',
          targetType: 'course',
          targetId: result.course.code,
          targetLabel: `${result.course.code} — ${result.course.title}`,
          details: `Added ${result.course.code} (${result.course.level}L, ${result.course.semester} Semester) to repository catalog.`,
        });

        res.status(201).json({ course: result.course });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/admin/courses/:code',
    requireAuth,
    requireApprovedAccount,
    requireAdmin,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const adminUser = req.user!;
        const code = decodeURIComponent(String(req.params.code || ''));
        const removed = await courseService.deleteCourse(code);
        if (!removed) {
          res.status(404).json({ error: `Course ${code} not found.` });
          return;
        }

        await auditService.recordEvent({
          actorId: adminUser.id,
          actorName: adminUser.fullName,
          actorRole: adminUser.role,
          action: 'course_removed',
          category: 'deletion',
          targetType: 'course',
          targetId: removed.code,
          targetLabel: `${removed.code} — ${removed.title}`,
          details: `Removed ${removed.code} (${removed.level}L, ${removed.semester} Semester) from repository catalog.`,
        });

        res.json({ deleted: true, course: removed });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/profile/courses',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        if (user.role !== 'lecturer') {
          sendUnauthorizedOrForbidden(
            res,
            403,
            'Only lecturer accounts manage taught courses.',
          );
          return;
        }
        const assignedCourses = Array.isArray(req.body?.assignedCourses)
          ? req.body.assignedCourses.map((c: unknown) => String(c))
          : null;
        if (!assignedCourses) {
          res.status(400).json({ error: 'assignedCourses array is required.' });
          return;
        }

        const updated = await authService.updateLecturerCourses(
          user.id,
          assignedCourses,
        );
        if (!updated) {
          res.status(404).json({ error: 'Lecturer account not found.' });
          return;
        }
        res.json({
          user: updated,
          capabilities: getRoleCapabilities(updated),
        });
      } catch (err) {
        next(err);
      }
    },
  );

  /* -------------------------- Material Routes ---------------------------- */

  const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const STORAGE_KEY_PATTERN = /^[0-9a-f-]{36}\/[a-zA-Z0-9._\-\/]+$/;

  router.post(
    '/materials/signed-url',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const materialId =
          typeof req.body?.materialId === 'string'
            ? req.body.materialId.trim()
            : '';
        const mode: 'view' | 'download' =
          req.body?.mode === 'download' ? 'download' : 'view';

        if (!UUID_PATTERN.test(materialId)) {
          res.status(400).json({ error: 'Invalid material ID.' });
          return;
        }

        const serviceKey = (
          process.env.SUPABASE_SERVICE_ROLE_KEY ||
          process.env.SUPABASE_SECRET_KEY ||
          ''
        ).trim();
        if (!serviceKey) {
          res.status(503).json({
            error: 'Server-side Storage signing is not configured.',
          });
          return;
        }

        const authHeader = req.get('authorization') || '';
        const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
          ? authHeader.slice(7).trim()
          : '';
        const accessToken =
          bearerToken ||
          (typeof req.body?.accessToken === 'string'
            ? req.body.accessToken.trim()
            : '');

        if (!accessToken) {
          res.status(401).json({ error: 'Authentication required.' });
          return;
        }

        const { data: verifiedData, error: verifyErr } =
          await supabase.auth.getUser(accessToken);
        const verifiedUser = verifiedData?.user;
        if (
          verifyErr ||
          !verifiedUser ||
          !verifiedUser.email ||
          verifiedUser.email.toLowerCase() !== user.email.toLowerCase()
        ) {
          res.status(403).json({ error: 'Session verification failed.' });
          return;
        }

        const supabaseUrl = (process.env.SUPABASE_URL || SUPABASE_URL)
          .trim()
          .replace(/\/rest\/v1\/?$/i, '')
          .replace(/\/+$/, '');
        const supabasePublicKey = (
          process.env.SUPABASE_ANON_KEY || SUPABASE_PUBLIC_KEY
        ).trim();

        const sbAdmin = createClient(supabaseUrl, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const sbUser = createClient(supabaseUrl, supabasePublicKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        });

        // Try reading with caller's verified JWT first (works even without service_role table SELECT grants),
        // then fall back to sbAdmin (useful when admin previews pending/restricted files uploaded by lecturers).
        let row: {
          id: string;
          user_id: string;
          course_code: string;
          content_type: string;
          approval_status: string;
          is_hidden: boolean;
          file_name: string;
          storage_key: string;
        } | null = null;

        const userLookup = await sbUser
          .from('materials')
          .select(
            'id, user_id, course_code, content_type, approval_status, is_hidden, file_name, storage_key',
          )
          .eq('id', materialId)
          .maybeSingle();

        if (!userLookup.error && userLookup.data) {
          row = userLookup.data;
        } else {
          const adminLookup = await sbAdmin
            .from('materials')
            .select(
              'id, user_id, course_code, content_type, approval_status, is_hidden, file_name, storage_key',
            )
            .eq('id', materialId)
            .maybeSingle();
          if (!adminLookup.error && adminLookup.data) {
            row = adminLookup.data;
          }
        }

        if (!row) {
          res.status(404).json({ error: 'Material not found or not accessible.' });
          return;
        }

        const isOwner = row.user_id === verifiedUser.id;
        const isRestricted =
          row.content_type === 'marking_schemes' ||
          row.content_type === 'results';
        const isPublicApproved =
          !row.is_hidden &&
          row.approval_status === 'approved' &&
          !isRestricted;

        let allowedView = false;
        let allowedDownload = false;

        if (user.role === 'admin') {
          allowedView = true;
          allowedDownload = !isRestricted;
        } else if (user.role === 'lecturer') {
          const assignedSet = new Set(
            (user.assignedCourses || []).map((c) => c.trim().toUpperCase()),
          );
          const inAssignedCourse = assignedSet.has(
            String(row.course_code || '').trim().toUpperCase(),
          );
          allowedView =
            isOwner || isPublicApproved || (isRestricted && inAssignedCourse);
          allowedDownload = allowedView;
        } else {
          allowedView = isPublicApproved;
          allowedDownload = isPublicApproved;
        }

        if (!allowedView || (mode === 'download' && !allowedDownload)) {
          res.status(403).json({
            error:
              mode === 'download'
                ? 'You do not have permission to download this file.'
                : 'You do not have permission to view this file.',
          });
          return;
        }

        const storageKey = String(row.storage_key || '').trim();
        if (
          !storageKey ||
          !STORAGE_KEY_PATTERN.test(storageKey) ||
          storageKey.includes('..')
        ) {
          res.status(400).json({ error: 'Invalid stored file path.' });
          return;
        }

        const signOptions =
          mode === 'download' ? { download: row.file_name || true } : undefined;
        const { data: signedData, error: signErr } = await sbAdmin.storage
          .from('app-files')
          .createSignedUrl(storageKey, 3600, signOptions);

        if (signErr || !signedData?.signedUrl) {
          res.status(404).json({
            error: signErr?.message || 'Object not found',
          });
          return;
        }

        res.json({ signedUrl: signedData.signedUrl });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/materials',
    requireAuth,
    requireApprovedAccount,
    async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const all = await materialService.listAllMaterials();
      const savedIds =
        user.role === 'student'
          ? new Set(await materialService.listSavedMaterialIds(user.id))
          : new Set<string>();

      const permitted = all.filter((item) => canViewMaterial(user, item).allowed);

      const scopeMine = req.query.scope === 'mine';
      const uploaderIdFilter =
        typeof req.query.uploaderId === 'string' &&
        req.query.uploaderId.trim() &&
        (user.role === 'admin' || req.query.uploaderId.trim() === user.id)
          ? req.query.uploaderId.trim()
          : null;
      const visibilityFilter =
        user.role === 'admin' &&
        (req.query.visibility === 'hidden' || req.query.visibility === 'visible')
          ? req.query.visibility
          : null;
      const statusFilter =
        typeof req.query.approvalStatus === 'string' &&
        VALID_STATUSES.has(req.query.approvalStatus)
          ? (req.query.approvalStatus as ApprovalStatus)
          : null;
      const levelFilter = req.query.level ? Number(req.query.level) : null;
      const semesterFilter =
        typeof req.query.semester === 'string' && VALID_SEMESTERS.has(req.query.semester)
          ? (req.query.semester as Semester)
          : null;
      const contentTypeFilter =
        typeof req.query.contentType === 'string' &&
        VALID_CONTENT_TYPES.has(req.query.contentType)
          ? (req.query.contentType as ContentType)
          : null;
      const courseCodeFilter =
        typeof req.query.courseCode === 'string' && req.query.courseCode.trim()
          ? req.query.courseCode.trim().toUpperCase()
          : null;
      const searchFilter =
        typeof req.query.search === 'string'
          ? req.query.search.trim().toLowerCase()
          : '';

      const filtered = permitted.filter((item) => {
        if (scopeMine && item.uploaderId !== user.id) return false;
        if (uploaderIdFilter && item.uploaderId !== uploaderIdFilter) return false;
        if (visibilityFilter === 'hidden' && !item.isHidden) return false;
        if (visibilityFilter === 'visible' && item.isHidden) return false;
        if (statusFilter && item.approvalStatus !== statusFilter) return false;
        if (levelFilter && item.level !== levelFilter) return false;
        if (semesterFilter && item.semester !== semesterFilter) return false;
        if (contentTypeFilter && item.contentType !== contentTypeFilter) return false;
        if (courseCodeFilter && item.courseCode !== courseCodeFilter) return false;
        if (searchFilter) {
          const hay = `${item.title} ${item.courseCode} ${item.courseTitle} ${item.uploaderName} ${item.session}`.toLowerCase();
          if (!hay.includes(searchFilter)) return false;
        }
        return true;
      });

      const sanitized = filtered.map(
        ({ storageKey: _storageKey, ...publicFields }) => ({
          ...publicFields,
          isSaved: savedIds.has(publicFields.id),
          canManage: canManageMaterial(user, publicFields as MaterialRecord).allowed,
          canDownload: canDownloadMaterial(user, publicFields as MaterialRecord).allowed,
          canSave: canSaveMaterial(user, publicFields as MaterialRecord).allowed,
        }),
      );

      const counts =
        user.role === 'student'
          ? {
              totalAccessible: permitted.length,
              filteredCount: sanitized.length,
              lectureNotes: permitted.filter((m) => m.contentType === 'lecture_notes')
                .length,
              pastQuestions: permitted.filter((m) => m.contentType === 'past_questions')
                .length,
              savedCount: savedIds.size,
            }
          : {
              totalAccessible: permitted.length,
              filteredCount: sanitized.length,
              myUploadsCount: permitted.filter((m) => m.uploaderId === user.id).length,
              pendingPastQuestionsCount: permitted.filter(
                (m) =>
                  m.contentType === 'past_questions' &&
                  m.approvalStatus === 'pending' &&
                  canManageMaterial(user, m).allowed,
              ).length,
              lectureNotes: permitted.filter((m) => m.contentType === 'lecture_notes')
                .length,
              pastQuestions: permitted.filter((m) => m.contentType === 'past_questions')
                .length,
              markingSchemes: permitted.filter(
                (m) => m.contentType === 'marking_schemes',
              ).length,
              results: permitted.filter((m) => m.contentType === 'results').length,
              savedCount: savedIds.size,
            };

      res.json({
        materials: sanitized,
        counts,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/materials/:id',
    requireAuth,
    requireApprovedAccount,
    async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      const materialId = String(req.params.id || '');
      const material = await materialService.getMaterialById(materialId);
      if (!material) {
        res.status(404).json({ error: 'Material not found.' });
        return;
      }

      const decision = canViewMaterial(user, material);
      await logRestrictedMaterialEvent(
        user,
        material,
        'metadata',
        decision.allowed,
        decision.reason,
      );
      if (!decision.allowed) {
        sendUnauthorizedOrForbidden(res, 403, decision.reason);
        return;
      }

      const { storageKey: _storageKey, ...publicFields } = material;
      res.json({
        material: {
          ...publicFields,
          canManage: canManageMaterial(user, material).allowed,
          canDownload: canDownloadMaterial(user, material).allowed,
          canSave: canSaveMaterial(user, material).allowed,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/materials/:id/view',
    requireAuth,
    requireApprovedAccount,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const materialId = String(req.params.id || '');
        const material = await materialService.getMaterialById(materialId);
        if (!material) {
          res.status(404).json({ error: 'Material not found.' });
          return;
        }

        const decision = canViewMaterial(user, material);
        await logRestrictedMaterialEvent(
          user,
          material,
          'view',
          decision.allowed,
          decision.reason,
        );
        if (!decision.allowed) {
          sendUnauthorizedOrForbidden(res, 403, decision.reason);
          return;
        }

        const filePath = await storageService.readPrivateFilePath(material.storageKey);
        res.setHeader('Content-Type', material.mimeType || 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `inline; filename="${material.fileName.replace(/"/g, '')}"`,
        );
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/materials/:id/download',
    requireAuth,
    requireApprovedAccount,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const materialId = String(req.params.id || '');
        const material = await materialService.getMaterialById(materialId);
        if (!material) {
          res.status(404).json({ error: 'Material not found.' });
          return;
        }

        const decision = canDownloadMaterial(user, material);
        await logRestrictedMaterialEvent(
          user,
          material,
          'download',
          decision.allowed,
          decision.reason,
        );
        if (!decision.allowed) {
          sendUnauthorizedOrForbidden(res, 403, decision.reason);
          return;
        }

        const filePath = await storageService.readPrivateFilePath(material.storageKey);
        res.setHeader('Content-Type', material.mimeType || 'application/pdf');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${material.fileName.replace(/"/g, '')}"`,
        );
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/materials',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    handleSingleFileUpload,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const courseCode =
          typeof req.body?.courseCode === 'string'
            ? req.body.courseCode.trim().toUpperCase()
            : '';
        const session =
          typeof req.body?.session === 'string' ? req.body.session.trim() : '2025/2026';
        const contentType =
          typeof req.body?.contentType === 'string' ? req.body.contentType : '';
        const semester =
          typeof req.body?.semester === 'string' ? req.body.semester : 'First';
        const rawLevel = Number(req.body?.level);

        if (!VALID_CONTENT_TYPES.has(contentType)) {
          res.status(400).json({ error: 'Invalid contentType.' });
          return;
        }

        const uploadCheck = canUploadToCourse(
          user,
          courseCode,
          contentType as ContentType,
        );
        if (!uploadCheck.allowed) {
          sendUnauthorizedOrForbidden(res, 403, uploadCheck.reason);
          return;
        }

        const course = await courseService.getCourseByCode(courseCode);
        if (!course) {
          res.status(404).json({ error: `Course ${courseCode} not found.` });
          return;
        }

        if (!title) {
          res.status(400).json({ error: 'Material title is required.' });
          return;
        }
        if (!VALID_SEMESTERS.has(semester)) {
          res.status(400).json({ error: 'Semester must be First or Second.' });
          return;
        }

        const level = VALID_LEVELS.has(rawLevel) ? (rawLevel as Level) : course.level;
        const uploadedFile = req.file;

        let fileName = `${course.code.replace(/\s+/g, '')}_${Date.now()}.pdf`;
        let mimeType = 'application/pdf';
        let fileBuffer: Buffer;

        if (uploadedFile) {
          const validation = validateUploadedFile(
            uploadedFile.originalname,
            uploadedFile.buffer,
          );
          if (!validation.valid || !validation.mimeType || !validation.safeFileName) {
            res.status(400).json({
              error: validation.error || 'Invalid file format or size.',
            });
            return;
          }
          fileName = validation.safeFileName;
          mimeType = validation.mimeType;
          fileBuffer = uploadedFile.buffer;
        } else if (req.is('multipart/form-data')) {
          res.status(400).json({ error: 'Please select a file to upload.' });
          return;
        } else {
          fileBuffer = buildSamplePdfBuffer([
            'Igbinedion University Okada - Department of ECE',
            `${course.code}: ${course.title}`,
            `Title: ${title}`,
            `Uploaded by: ${user.fullName} (${user.role})`,
          ]);
        }

        const created = await materialService.createMaterial({
          title,
          courseCode: course.code,
          courseTitle: course.title,
          level,
          semester: semester as Semester,
          session: session || '2025/2026',
          contentType: contentType as ContentType,
          uploaderId: user.id,
          uploaderName: user.fullName,
          approvalStatus:
            contentType === 'past_questions' ? 'pending' : 'approved',
          fileName,
          mimeType,
          fileBuffer,
        });

        await logRestrictedMaterialEvent(user, created, 'upload', true);

        const { storageKey: _storageKey, ...publicFields } = created;
        res.status(201).json({ material: publicFields });
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    '/materials/:id',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const materialId = String(req.params.id || '');
        const material = await materialService.getMaterialById(materialId);
        if (!material) {
          res.status(404).json({ error: 'Material not found.' });
          return;
        }

        const decision = canManageMaterial(user, material);
        if (!decision.allowed) {
          await logRestrictedMaterialEvent(
            user,
            material,
            'update',
            false,
            decision.reason,
          );
          sendUnauthorizedOrForbidden(res, 403, decision.reason);
          return;
        }

        const patch: {
          title?: string;
          courseCode?: string;
          courseTitle?: string;
          level?: Level;
          contentType?: ContentType;
          approvalStatus?: ApprovalStatus;
          isHidden?: boolean;
          semester?: Semester;
          session?: string;
        } = {};

        const targetCourseCode =
          typeof req.body?.courseCode === 'string' && req.body.courseCode.trim()
            ? req.body.courseCode.trim().toUpperCase()
            : material.courseCode;
        const targetContentType =
          typeof req.body?.contentType === 'string' && req.body.contentType.trim()
            ? req.body.contentType.trim()
            : material.contentType;

        if (!VALID_CONTENT_TYPES.has(targetContentType)) {
          res.status(400).json({ error: 'Invalid contentType.' });
          return;
        }

        if (
          targetCourseCode !== material.courseCode ||
          targetContentType !== material.contentType
        ) {
          const targetPerm = canUploadToCourse(
            user,
            targetCourseCode,
            targetContentType as ContentType,
          );
          if (!targetPerm.allowed) {
            sendUnauthorizedOrForbidden(res, 403, targetPerm.reason);
            return;
          }
          const targetCourse = await courseService.getCourseByCode(targetCourseCode);
          if (!targetCourse) {
            res.status(404).json({ error: `Course ${targetCourseCode} not found.` });
            return;
          }
          patch.courseCode = targetCourse.code;
          patch.courseTitle = targetCourse.title;
          patch.contentType = targetContentType as ContentType;
        }

        if (req.body?.level !== undefined) {
          const rawLvl = Number(req.body.level);
          if (!VALID_LEVELS.has(rawLvl)) {
            res.status(400).json({ error: 'Level must be 100, 200, 300, 400, or 500.' });
            return;
          }
          patch.level = rawLvl as Level;
        }

        if (typeof req.body?.title === 'string' && req.body.title.trim()) {
          patch.title = req.body.title.trim();
        }
        if (typeof req.body?.approvalStatus === 'string') {
          if (!VALID_STATUSES.has(req.body.approvalStatus)) {
            res.status(400).json({ error: 'Invalid approvalStatus.' });
            return;
          }
          patch.approvalStatus = req.body.approvalStatus as ApprovalStatus;
        }
        if (typeof req.body?.isHidden === 'boolean') {
          if (user.role !== 'admin') {
            sendUnauthorizedOrForbidden(
              res,
              403,
              'Only administrators can hide or unhide repository materials.',
            );
            return;
          }
          patch.isHidden = req.body.isHidden;
        }
        if (typeof req.body?.semester === 'string') {
          if (!VALID_SEMESTERS.has(req.body.semester)) {
            res.status(400).json({ error: 'Invalid semester.' });
            return;
          }
          patch.semester = req.body.semester as Semester;
        }
        if (typeof req.body?.session === 'string' && req.body.session.trim()) {
          patch.session = req.body.session.trim();
        }

        const updated = await materialService.updateMaterial(material.id, patch);
        if (!updated) {
          res.status(404).json({ error: 'Material not found.' });
          return;
        }

        if (
          patch.approvalStatus &&
          patch.approvalStatus !== material.approvalStatus &&
          (patch.approvalStatus === 'approved' || patch.approvalStatus === 'rejected')
        ) {
          await auditService.recordEvent({
            actorId: user.id,
            actorName: user.fullName,
            actorRole: user.role,
            action:
              patch.approvalStatus === 'approved'
                ? 'material_approved'
                : 'material_rejected',
            category: 'approval',
            targetType: 'material',
            targetId: updated.id,
            targetLabel: `${updated.courseCode} — ${updated.title}`,
            details: `${user.role === 'admin' ? 'Admin' : 'Course lecturer'} marked material as ${patch.approvalStatus}.`,
          });
        }

        if (typeof patch.isHidden === 'boolean' && patch.isHidden !== Boolean(material.isHidden)) {
          await auditService.recordEvent({
            actorId: user.id,
            actorName: user.fullName,
            actorRole: user.role,
            action: patch.isHidden ? 'material_hidden' : 'material_unhidden',
            category: 'approval',
            targetType: 'material',
            targetId: updated.id,
            targetLabel: `${updated.courseCode} — ${updated.title}`,
            details: patch.isHidden
              ? 'Hidden from student repository catalog by administrator.'
              : 'Restored visibility in student repository catalog by administrator.',
          });
        }

        await logRestrictedMaterialEvent(user, updated, 'update', true);

        const { storageKey: _storageKey, ...publicFields } = updated;
        res.json({ material: publicFields });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/materials/:id',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const materialId = String(req.params.id || '');
        const material = await materialService.getMaterialById(materialId);
        if (!material) {
          res.status(404).json({ error: 'Material not found.' });
          return;
        }

        const decision = canManageMaterial(user, material);
        if (!decision.allowed) {
          await logRestrictedMaterialEvent(
            user,
            material,
            'delete',
            false,
            decision.reason,
          );
          sendUnauthorizedOrForbidden(res, 403, decision.reason);
          return;
        }

        await materialService.deleteMaterial(material.id);
        await auditService.recordEvent({
          actorId: user.id,
          actorName: user.fullName,
          actorRole: user.role,
          action: 'material_deleted',
          category: 'deletion',
          targetType: 'material',
          targetId: material.id,
          targetLabel: `${material.courseCode} — ${material.title}`,
          details: `Deleted ${material.contentType.replace('_', ' ')} (${material.fileName}).`,
        });

        res.json({ deleted: true, id: material.id });
      } catch (err) {
        next(err);
      }
    },
  );

  /* ------------------------- Saved Bookmarks ----------------------------- */

  router.get(
    '/saved',
    requireAuth,
    requireApprovedAccount,
    async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.user!;
      if (user.role !== 'student') {
        res.json({ saved: [] });
        return;
      }

      const savedIds = await materialService.listSavedMaterialIds(user.id);
      const all = await materialService.listAllMaterials();
      const savedMaterials = all
        .filter((m) => savedIds.includes(m.id) && canViewMaterial(user, m).allowed)
        .map(({ storageKey: _storageKey, ...publicFields }) => ({
          ...publicFields,
          isSaved: true,
          canSave: true,
          canManage: false,
        }));

      res.json({ saved: savedMaterials });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/saved/:materialId',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const materialId = String(req.params.materialId || '');
        const material = await materialService.getMaterialById(materialId);
        if (!material) {
          res.status(404).json({ error: 'Material not found.' });
          return;
        }

        const decision = canSaveMaterial(user, material);
        if (!decision.allowed) {
          sendUnauthorizedOrForbidden(res, 403, decision.reason);
          return;
        }

        const record = await materialService.saveMaterial(user.id, material.id);
        res.status(201).json({ saved: record });
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/saved/:materialId',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const materialId = String(req.params.materialId || '');
        if (user.role !== 'student') {
          sendUnauthorizedOrForbidden(
            res,
            403,
            'Only students maintain saved material bookmarks.',
          );
          return;
        }
        const removed = await materialService.unsaveMaterial(user.id, materialId);
        res.json({ removed, materialId });
      } catch (err) {
        next(err);
      }
    },
  );

  /* --------------------- Private File Storage Endpoints ------------------ */

  const ALLOWED_SERVE_MIMES = new Set<string>([
    'application/pdf',
    'application/epub+zip',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]);

  router.post(
    '/files/validate',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    handleSingleFileUpload,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const courseCode =
          typeof req.body?.courseCode === 'string'
            ? req.body.courseCode.trim().toUpperCase()
            : '';
        const contentType =
          typeof req.body?.contentType === 'string' ? req.body.contentType : '';

        if (!VALID_CONTENT_TYPES.has(contentType)) {
          res.status(400).json({ error: 'Invalid contentType.' });
          return;
        }

        const uploadCheck = canUploadToCourse(
          user,
          courseCode,
          contentType as ContentType,
        );
        if (!uploadCheck.allowed) {
          sendUnauthorizedOrForbidden(res, 403, uploadCheck.reason);
          return;
        }

        const existingCourse = await courseService.getCourseByCode(courseCode);
        if (!existingCourse) {
          res.status(404).json({ error: `Course ${courseCode} is not in the catalog.` });
          return;
        }

        const uploadedFile = req.file;
        if (!uploadedFile) {
          res.status(400).json({ error: 'Please select a file to upload.' });
          return;
        }

        const validation = validateUploadedFile(
          uploadedFile.originalname,
          uploadedFile.buffer,
        );
        if (!validation.valid || !validation.mimeType || !validation.safeFileName) {
          res.status(400).json({
            error: validation.error || 'Invalid file format or size.',
          });
          return;
        }

        res.status(200).json({
          valid: true,
          fileName: validation.safeFileName,
          mimeType: validation.mimeType,
          fileSizeBytes: uploadedFile.buffer.length,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    '/files/upload',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    handleSingleFileUpload,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const courseCode =
          typeof req.body?.courseCode === 'string'
            ? req.body.courseCode.trim().toUpperCase()
            : '';
        const contentType =
          typeof req.body?.contentType === 'string' ? req.body.contentType : '';

        if (!VALID_CONTENT_TYPES.has(contentType)) {
          res.status(400).json({ error: 'Invalid contentType.' });
          return;
        }

        const uploadCheck = canUploadToCourse(
          user,
          courseCode,
          contentType as ContentType,
        );
        if (!uploadCheck.allowed) {
          sendUnauthorizedOrForbidden(res, 403, uploadCheck.reason);
          return;
        }

        const existingCourse = await courseService.getCourseByCode(courseCode);
        if (!existingCourse) {
          res.status(404).json({ error: `Course ${courseCode} is not in the catalog.` });
          return;
        }

        const uploadedFile = req.file;
        if (!uploadedFile) {
          res.status(400).json({ error: 'Please select a file to upload.' });
          return;
        }

        const validation = validateUploadedFile(
          uploadedFile.originalname,
          uploadedFile.buffer,
        );
        if (!validation.valid || !validation.mimeType || !validation.safeFileName) {
          res.status(400).json({
            error: validation.error || 'Invalid file format or size.',
          });
          return;
        }

        const safeExt =
          path.extname(validation.safeFileName).replace(/[^a-zA-Z0-9.]/g, '') || '.pdf';
        const safeCourse = courseCode.replace(/[^a-zA-Z0-9]/g, '');
        const storageKey = `${contentType}/${safeCourse}_${crypto.randomUUID().slice(0, 12)}${safeExt}`;

        const { sizeBytes } = await storageService.savePrivateFile(
          storageKey,
          uploadedFile.buffer,
        );

        res.status(201).json({
          fileName: validation.safeFileName,
          mimeType: validation.mimeType,
          fileSizeBytes: sizeBytes,
          storageKey,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    '/files/:mode',
    requireAuth,
    requireApprovedAccount,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        const mode = req.params.mode === 'download' ? 'download' : 'view';
        const storageKey =
          typeof req.query.key === 'string' ? req.query.key.trim() : '';
        const rawName =
          typeof req.query.name === 'string' ? req.query.name.trim() : 'document.pdf';
        const rawMime =
          typeof req.query.mime === 'string' ? req.query.mime.trim() : 'application/pdf';

        if (!storageKey) {
          res.status(400).json({ error: 'Missing file key.' });
          return;
        }

        const isRestrictedPath =
          storageKey.startsWith('marking_schemes/') ||
          storageKey.startsWith('results/');

        if (user.role === 'student' && isRestrictedPath) {
          sendUnauthorizedOrForbidden(
            res,
            403,
            'Students cannot access marking schemes or results.',
          );
          return;
        }

        if (user.role === 'admin' && mode === 'download' && isRestrictedPath) {
          sendUnauthorizedOrForbidden(
            res,
            403,
            'Marking schemes and results are view-only for administrators.',
          );
          return;
        }

        const filePath = await storageService.readPrivateFilePath(storageKey);
        const safeMime = ALLOWED_SERVE_MIMES.has(rawMime)
          ? rawMime
          : 'application/octet-stream';
        const safeName = path.basename(rawName).replace(/["\r\n]/g, '') || 'document.pdf';

        res.setHeader('Content-Type', safeMime);
        res.setHeader(
          'Content-Disposition',
          `${mode === 'download' ? 'attachment' : 'inline'}; filename="${safeName}"`,
        );
        res.setHeader('Cache-Control', 'no-store');
        fs.createReadStream(filePath).pipe(res);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/files',
    requireAuth,
    requireApprovedAccount,
    requireSameOrigin,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const user = req.user!;
        if (user.role !== 'lecturer' && user.role !== 'admin') {
          sendUnauthorizedOrForbidden(
            res,
            403,
            'Only lecturers or administrators can remove stored files.',
          );
          return;
        }
        const storageKey =
          typeof req.query.key === 'string' ? req.query.key.trim() : '';
        if (!storageKey) {
          res.status(400).json({ error: 'Missing file key.' });
          return;
        }
        await storageService.deletePrivateFile(storageKey);
        res.json({ deleted: true });
      } catch (err) {
        next(err);
      }
    },
  );

  /* ---------------------- Permission Verification Probes ----------------- */

  router.get(
    '/permissions/summary',
    requireAuth,
    requireApprovedAccount,
    (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'student') {
      res.json({
        capabilities: getRoleCapabilities(user),
        probes: [],
      });
      return;
    }
    res.json({
      capabilities: getRoleCapabilities(user),
      probes: [
        {
          id: 'probe-marking-scheme-read',
          label: 'Read ECE 301 Marking Scheme',
          method: 'GET',
          endpoint: '/api/materials/mat-ece301-scheme-01',
          body: null,
          rule: 'Students blocked (403); owning Lecturer & Admin audit allowed (200).',
        },
        {
          id: 'probe-results-read',
          label: 'Read ECE 201 Results Sheet',
          method: 'GET',
          endpoint: '/api/materials/mat-ece201-results-01',
          body: null,
          rule: 'Students & non-owning Lecturers blocked (403); owning Lecturer & Admin audit allowed (200).',
        },
        {
          id: 'probe-pending-pq-read',
          label: 'Read Pending ECE 305 Past Question',
          method: 'GET',
          endpoint: '/api/materials/mat-ece305-pq-pending',
          body: null,
          rule: 'Students blocked until approved (403); ECE 305 Lecturer & Admin allowed (200).',
        },
        {
          id: 'probe-cross-course-edit',
          label: 'Modify ECE 201 Lecture Note (Cross-Course Ownership Check)',
          method: 'PATCH',
          endpoint: '/api/materials/mat-ece201-notes-01',
          body: { title: 'Module 2: Nodal, Mesh Analysis & Thevenin Equivalents' },
          rule: 'Students & unassigned Lecturers blocked (403); ECE 201 Lecturer & Admin allowed (200).',
        },
        {
          id: 'probe-results-mutate',
          label: 'Modify ECE 301 Results Sheet (Audit Lock Check)',
          method: 'PATCH',
          endpoint: '/api/materials/mat-ece301-results-01',
          body: { approvalStatus: 'approved' },
          rule: 'Admin is view-only audit on results (403); Students blocked (403); owning Lecturer allowed (200).',
        },
        {
          id: 'probe-scheme-download',
          label: 'Download ECE 301 Marking Scheme (View-Only Audit Check)',
          method: 'GET',
          endpoint: '/api/materials/mat-ece301-scheme-01/download',
          body: null,
          rule: 'Admin is view-only on marking schemes & results (403); owning Lecturer allowed (200).',
        },
        {
          id: 'probe-cross-course-upload',
          label: 'Upload Note to ECE 201 (Cross-Course Upload Check)',
          method: 'POST',
          endpoint: '/api/materials',
          body: {
            title: 'Test Upload to ECE 201',
            courseCode: 'ECE 201',
            contentType: 'lecture_notes',
            semester: 'First',
            session: '2025/2026',
          },
          rule: 'Students & unassigned Lecturers blocked (403); ECE 201 Lecturer & Admin allowed (201).',
        },
      ],
    });
  });

  return router;
}
