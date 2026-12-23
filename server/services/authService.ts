import crypto from 'node:crypto';
import type { AuthService, Level, PublicUser, Role, UserRecord } from '../types.ts';
import { courseService } from './courseService.ts';
import { localDb } from './localStore.ts';

const ADMIN_USER_ID = 'user-admin-env';

const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

const INSTITUTIONAL_EMAIL_REGEX = /^[^\s@]+@iuokada\.edu\.ng$/;
const ALLOWED_DEPARTMENTS = new Set([
  'Computer Engineering',
  'Electrical Engineering',
]);

function normalizeDepartment(raw?: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return ALLOWED_DEPARTMENTS.has(trimmed)
    ? trimmed
    : 'Electrical & Computer Engineering';
}

export interface SessionPayload {
  sub: string;
  role: Role;
  exp: number;
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getEnvAdminCredentials(): { email: string; password: string } | null {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) {
    return null;
  }
  return { email, password };
}

function buildEnvAdminPublicUser(email: string): PublicUser {
  return {
    id: ADMIN_USER_ID,
    fullName: 'Departmental Administrator',
    email,
    role: 'admin',
    accountStatus: 'approved',
    rejectionReason: null,
    emailVerified: true,
    identifier: 'IUO/ADMIN/ECE',
    department: 'Electrical & Computer Engineering',
    level: null,
    assignedCourses: [],
  };
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}

export function signSessionToken(user: PublicUser): string {
  const payload: SessionPayload = {
    sub: user.id,
    role: user.role,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) {
    return null;
  }

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encodedPayload)
    .digest('base64url');

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8'),
    ) as SessionPayload;
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

class LocalAuthService implements AuthService {
  isInstitutionalEmail(email: string): boolean {
    const normalized = email.trim().toLowerCase();
    return INSTITUTIONAL_EMAIL_REGEX.test(normalized);
  }

  toPublicUser(user: UserRecord): PublicUser {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      role: user.role,
      accountStatus: user.accountStatus,
      rejectionReason: user.rejectionReason,
      emailVerified: user.emailVerified,
      identifier: user.identifier,
      department: user.department,
      level: user.level,
      assignedCourses: [...user.assignedCourses],
    };
  }

  async listDemoAccounts(): Promise<PublicUser[]> {
    return localDb.users
      .filter(
        (u) =>
          u.isDemoAccount &&
          (u.role === 'student' || u.role === 'lecturer'),
      )
      .map((u) => this.toPublicUser(u));
  }

  async loginDemoAccount(userId: string): Promise<PublicUser | null> {
    const user = localDb.users.find(
      (u) =>
        u.id === userId &&
        u.isDemoAccount &&
        (u.role === 'student' || u.role === 'lecturer'),
    );
    return user ? this.toPublicUser(user) : null;
  }

  async loginWithPassword(
    email: string,
    password: string,
    preferredRole?: 'student' | 'lecturer',
  ): Promise<{ user?: PublicUser; error?: string; statusCode?: number }> {
    const normalizedEmail = email.trim().toLowerCase();

    // Check server-configured Admin credentials first (no UI exposure)
    const adminCreds = getEnvAdminCredentials();
    if (adminCreds && timingSafeTextEqual(normalizedEmail, adminCreds.email)) {
      if (timingSafeTextEqual(password, adminCreds.password)) {
        return { user: buildEnvAdminPublicUser(adminCreds.email) };
      }
      return { statusCode: 401, error: 'Invalid email or password.' };
    }

    if (!this.isInstitutionalEmail(normalizedEmail)) {
      return {
        statusCode: 400,
        error: 'Only email addresses ending in @iuokada.edu.ng are accepted.',
      };
    }

    const user = localDb.users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (!user || !user.passwordHash || !user.passwordSalt) {
      return { statusCode: 401, error: 'Invalid email or password.' };
    }

    const valid = verifyPassword(password, user.passwordSalt, user.passwordHash);
    if (!valid) {
      return { statusCode: 401, error: 'Invalid email or password.' };
    }

    if (preferredRole && user.role !== preferredRole) {
      return {
        statusCode: 403,
        error: `This email is registered as a ${user.role} account, not ${preferredRole}.`,
      };
    }

    return { user: this.toPublicUser(user) };
  }

  async registerAccount(input: {
    role: 'student' | 'lecturer';
    fullName: string;
    email: string;
    password: string;
    identifier: string;
    department?: string;
    level?: Level | null;
    assignedCourses?: string[];
  }): Promise<{ user?: PublicUser; error?: string; statusCode?: number }> {
    const normalizedEmail = input.email.trim().toLowerCase();

    if (!this.isInstitutionalEmail(normalizedEmail)) {
      return {
        statusCode: 400,
        error: 'Only email addresses ending in @iuokada.edu.ng are accepted.',
      };
    }

    const adminCreds = getEnvAdminCredentials();
    if (adminCreds && timingSafeTextEqual(normalizedEmail, adminCreds.email)) {
      return {
        statusCode: 409,
        error: 'An account with this email address already exists.',
      };
    }

    const existing = localDb.users.find((u) => u.email.toLowerCase() === normalizedEmail);
    if (existing) {
      return {
        statusCode: 409,
        error: 'An account with this email address already exists.',
      };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = hashPassword(input.password, salt);

    const validCourseCodes = new Set(
      (await courseService.listCourses()).map((c) => c.code),
    );
    const safeCourses = Array.isArray(input.assignedCourses)
      ? input.assignedCourses
          .map((c) => String(c).trim().toUpperCase())
          .filter((c) => validCourseCodes.has(c))
      : [];

    // Role and accountStatus are strictly server-controlled
    const isStudent = input.role === 'student';

    const newUser: UserRecord = {
      id: `user-${input.role}-${crypto.randomUUID().slice(0, 8)}`,
      fullName: input.fullName.trim(),
      email: normalizedEmail,
      passwordHash,
      passwordSalt: salt,
      role: input.role,
      accountStatus: isStudent ? 'approved' : 'pending',
      rejectionReason: null,
      emailVerified: true,
      emailVerificationToken: null,
      identifier: input.identifier.trim().toUpperCase(),
      department: normalizeDepartment(input.department),
      level: isStudent ? (input.level ?? 300) : null,
      assignedCourses: isStudent ? [] : safeCourses,
      isDemoAccount: false,
    };

    localDb.users.push(newUser);
    return { user: this.toPublicUser(newUser) };
  }

  async requestEmailVerification(
    userId: string,
  ): Promise<{ mode: 'local_bypass' | 'supabase_required'; verified: boolean }> {
    const user = localDb.users.find((u) => u.id === userId);
    if (!user) {
      return { mode: 'local_bypass', verified: false };
    }
    return { mode: 'local_bypass', verified: user.emailVerified };
  }

  async listLecturerAccounts(): Promise<PublicUser[]> {
    return localDb.users
      .filter((u) => u.role === 'lecturer')
      .map((u) => this.toPublicUser(u));
  }

  async reviewLecturerAccount(
    userId: string,
    decision: {
      accountStatus: 'approved' | 'rejected';
      rejectionReason?: string | null;
      assignedCourses?: string[];
    },
  ): Promise<PublicUser | null> {
    const user = localDb.users.find((u) => u.id === userId && u.role === 'lecturer');
    if (!user) {
      return null;
    }

    user.accountStatus = decision.accountStatus;
    if (decision.accountStatus === 'rejected') {
      user.rejectionReason =
        typeof decision.rejectionReason === 'string' && decision.rejectionReason.trim()
          ? decision.rejectionReason.trim()
          : 'Your lecturer account application was declined by the department administrator.';
    } else {
      user.rejectionReason = null;
    }

    if (Array.isArray(decision.assignedCourses)) {
      const validCourseCodes = new Set(
        (await courseService.listCourses()).map((c) => c.code),
      );
      user.assignedCourses = decision.assignedCourses
        .map((c) => String(c).trim().toUpperCase())
        .filter((c) => validCourseCodes.has(c));
    }

    return this.toPublicUser(user);
  }

  async updateLecturerCourses(
    userId: string,
    assignedCourses: string[],
  ): Promise<PublicUser | null> {
    const user = localDb.users.find(
      (u) =>
        u.id === userId &&
        u.role === 'lecturer' &&
        u.accountStatus === 'approved',
    );
    if (!user) {
      return null;
    }

    const validCourseCodes = new Set(
      (await courseService.listCourses()).map((c) => c.code),
    );
    user.assignedCourses = Array.from(
      new Set(
        assignedCourses
          .map((c) => String(c).trim().toUpperCase())
          .filter((c) => validCourseCodes.has(c)),
      ),
    );

    return this.toPublicUser(user);
  }

  async deleteLecturerAccount(userId: string): Promise<PublicUser | null> {
    const idx = localDb.users.findIndex(
      (u) => u.id === userId && u.role === 'lecturer',
    );
    if (idx === -1) {
      return null;
    }

    const [removed] = localDb.users.splice(idx, 1);

    // Keep uploaded files intact and label them as belonging to a former lecturer
    for (const mat of localDb.materials) {
      if (mat.uploaderId === removed.id) {
        mat.uploaderIsFormerLecturer = true;
        if (!mat.uploaderName.toLowerCase().includes('former lecturer')) {
          mat.uploaderName = `${mat.uploaderName} (former lecturer)`;
        }
      }
    }

    return this.toPublicUser(removed);
  }

  async deleteOwnAccount(userId: string): Promise<PublicUser | null> {
    if (userId === ADMIN_USER_ID) {
      return null;
    }

    const idx = localDb.users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      return null;
    }

    const [removed] = localDb.users.splice(idx, 1);

    // Remove student bookmarks
    localDb.savedMaterials = localDb.savedMaterials.filter(
      (s) => s.userId !== removed.id,
    );

    // Keep lecturer uploaded files intact and label as former lecturer
    if (removed.role === 'lecturer') {
      for (const mat of localDb.materials) {
        if (mat.uploaderId === removed.id) {
          mat.uploaderIsFormerLecturer = true;
          if (!mat.uploaderName.toLowerCase().includes('former lecturer')) {
            mat.uploaderName = `${mat.uploaderName} (former lecturer)`;
          }
        }
      }
    }

    return this.toPublicUser(removed);
  }

  async loginOrCreateSupabaseUser(input: {
    email: string;
    fullName?: string;
    role?: 'student' | 'lecturer';
    identifier?: string;
    department?: string;
    level?: Level | null;
    assignedCourses?: string[];
  }): Promise<{ user?: PublicUser; error?: string; statusCode?: number }> {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (!normalizedEmail) {
      return { statusCode: 400, error: 'Verified email address is required.' };
    }

    const adminCreds = getEnvAdminCredentials();
    if (adminCreds && timingSafeTextEqual(normalizedEmail, adminCreds.email)) {
      return { user: buildEnvAdminPublicUser(adminCreds.email) };
    }

    const existing = localDb.users.find(
      (u) => u.email.toLowerCase() === normalizedEmail,
    );
    if (existing) {
      if (
        typeof input.department === 'string' &&
        ALLOWED_DEPARTMENTS.has(input.department.trim())
      ) {
        existing.department = input.department.trim();
      }
      return { user: this.toPublicUser(existing) };
    }

    const role: 'student' | 'lecturer' =
      input.role === 'lecturer' ? 'lecturer' : 'student';
    const isStudent = role === 'student';
    const validCourseCodes = new Set(
      (await courseService.listCourses()).map((c) => c.code),
    );
    const safeCourses = Array.isArray(input.assignedCourses)
      ? input.assignedCourses
          .map((c) => String(c).trim().toUpperCase())
          .filter((c) => validCourseCodes.has(c))
      : [];

    const defaultName = normalizedEmail.split('@')[0] || 'IUO User';
    const newUser: UserRecord = {
      id: `user-${role}-${crypto.randomUUID().slice(0, 8)}`,
      fullName: (input.fullName || '').trim() || defaultName,
      email: normalizedEmail,
      passwordHash: '',
      passwordSalt: '',
      role,
      accountStatus: isStudent ? 'approved' : 'pending',
      rejectionReason: null,
      emailVerified: true,
      identifier:
        (input.identifier || '').trim() ||
        (isStudent ? 'IUO/ENG/ECE/NEW' : 'IUO/STAFF/ECE/NEW'),
      department: normalizeDepartment(input.department),
      level:
        isStudent && input.level && [100, 200, 300, 400, 500].includes(input.level)
          ? input.level
          : isStudent
            ? 300
            : null,
      assignedCourses: isStudent ? [] : safeCourses,
      isDemoAccount: false,
    };

    localDb.users.push(newUser);
    return { user: this.toPublicUser(newUser) };
  }

  async getUserById(userId: string): Promise<PublicUser | null> {
    if (userId === ADMIN_USER_ID) {
      const adminCreds = getEnvAdminCredentials();
      return adminCreds ? buildEnvAdminPublicUser(adminCreds.email) : null;
    }
    const user = localDb.users.find((u) => u.id === userId);
    return user ? this.toPublicUser(user) : null;
  }
}

export const authService: AuthService = new LocalAuthService();
