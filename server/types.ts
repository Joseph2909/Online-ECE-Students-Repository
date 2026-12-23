export type Role = 'student' | 'lecturer' | 'admin';

export type Level = 100 | 200 | 300 | 400 | 500;

export type Semester = 'First' | 'Second';

export type ContentType =
  | 'lecture_notes'
  | 'past_questions'
  | 'marking_schemes'
  | 'results';

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type AccountStatus = 'pending' | 'approved' | 'rejected';

export interface UserRecord {
  id: string;
  fullName: string;
  email: string;
  passwordHash: string | null;
  passwordSalt: string | null;
  role: Role;
  accountStatus: AccountStatus;
  rejectionReason: string | null;
  emailVerified: boolean;
  emailVerificationToken?: string | null;
  identifier: string;
  department: string;
  level: Level | null;
  assignedCourses: string[];
  isDemoAccount: boolean;
}

export interface PublicUser {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  accountStatus: AccountStatus;
  rejectionReason: string | null;
  emailVerified: boolean;
  identifier: string;
  department: string;
  level: Level | null;
  assignedCourses: string[];
}

export interface CourseRecord {
  code: string;
  title: string;
  level: Level;
  semester: Semester;
  lecturerId: string;
  lecturerName: string;
}

export interface MaterialRecord {
  id: string;
  title: string;
  courseCode: string;
  courseTitle: string;
  level: Level;
  semester: Semester;
  session: string;
  contentType: ContentType;
  uploaderId: string;
  uploaderName: string;
  uploaderIsFormerLecturer?: boolean;
  uploadDate: string;
  approvalStatus: ApprovalStatus;
  isHidden?: boolean;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  storageKey: string;
}

export interface SavedMaterialRecord {
  userId: string;
  materialId: string;
  savedAt: string;
}

export interface MaterialFilter {
  level?: Level;
  semester?: Semester;
  contentType?: ContentType;
  courseCode?: string;
  search?: string;
  approvalStatus?: ApprovalStatus;
}

export interface CreateMaterialInput {
  title: string;
  courseCode: string;
  courseTitle: string;
  level: Level;
  semester: Semester;
  session: string;
  contentType: ContentType;
  uploaderId: string;
  uploaderName: string;
  approvalStatus?: ApprovalStatus;
  fileName: string;
  mimeType: string;
  fileBuffer: Buffer;
}

export interface UpdateMaterialInput {
  title?: string;
  courseCode?: string;
  courseTitle?: string;
  level?: Level;
  contentType?: ContentType;
  approvalStatus?: ApprovalStatus;
  isHidden?: boolean;
  semester?: Semester;
  session?: string;
}

export type AuditCategory = 'approval' | 'deletion' | 'restricted_access';

export type AuditAction =
  | 'lecturer_approved'
  | 'lecturer_rejected'
  | 'lecturer_deleted'
  | 'account_deleted'
  | 'course_added'
  | 'course_removed'
  | 'material_approved'
  | 'material_rejected'
  | 'material_hidden'
  | 'material_unhidden'
  | 'material_deleted'
  | 'marking_scheme_viewed'
  | 'marking_scheme_downloaded'
  | 'marking_scheme_uploaded'
  | 'marking_scheme_updated'
  | 'results_viewed'
  | 'results_downloaded'
  | 'results_uploaded'
  | 'results_updated'
  | 'restricted_access_denied';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  action: AuditAction;
  category: AuditCategory;
  targetType: 'course' | 'lecturer' | 'material';
  targetId: string;
  targetLabel: string;
  details: string;
}

export interface RoleCapabilities {
  role: Role;
  canViewLectureNotes: boolean;
  canViewApprovedPastQuestions: boolean;
  canViewUnapprovedPastQuestions?: boolean;
  canViewMarkingSchemes?: boolean;
  canViewResults?: boolean;
  canUploadOwnCoursesOnly?: boolean;
  canManageAllNotesAndPastQuestions?: boolean;
  canMutateMarkingSchemesOrResults?: boolean;
  canSaveMaterials: boolean;
  summary: string;
}

/* ==========================================================================
   Supabase-Ready Service Interfaces
   Replace the local implementations in server/services/* with Supabase
   adapters implementing these exact contracts without altering routes or UI.
   ========================================================================== */

export interface AuthService {
  isInstitutionalEmail(email: string): boolean;
  listDemoAccounts(): Promise<PublicUser[]>;
  loginDemoAccount(userId: string): Promise<PublicUser | null>;
  loginWithPassword(
    email: string,
    password: string,
    preferredRole?: 'student' | 'lecturer',
  ): Promise<{ user?: PublicUser; error?: string; statusCode?: number }>;
  registerAccount(input: {
    role: 'student' | 'lecturer';
    fullName: string;
    email: string;
    password: string;
    identifier: string;
    department?: string;
    level?: Level | null;
    assignedCourses?: string[];
  }): Promise<{ user?: PublicUser; error?: string; statusCode?: number }>;
  loginOrCreateSupabaseUser(input: {
    email: string;
    fullName?: string;
    role?: 'student' | 'lecturer';
    identifier?: string;
    department?: string;
    level?: Level | null;
    assignedCourses?: string[];
  }): Promise<{ user?: PublicUser; error?: string; statusCode?: number }>;
  requestEmailVerification(
    userId: string,
  ): Promise<{ mode: 'local_bypass' | 'supabase_required'; verified: boolean }>;
  listLecturerAccounts(): Promise<PublicUser[]>;
  reviewLecturerAccount(
    userId: string,
    decision: {
      accountStatus: 'approved' | 'rejected';
      rejectionReason?: string | null;
      assignedCourses?: string[];
    },
  ): Promise<PublicUser | null>;
  updateLecturerCourses(
    userId: string,
    assignedCourses: string[],
  ): Promise<PublicUser | null>;
  deleteLecturerAccount(userId: string): Promise<PublicUser | null>;
  deleteOwnAccount(userId: string): Promise<PublicUser | null>;
  getUserById(userId: string): Promise<PublicUser | null>;
  toPublicUser(user: UserRecord): PublicUser;
}

export interface CourseService {
  listCourses(): Promise<CourseRecord[]>;
  getCourseByCode(code: string): Promise<CourseRecord | null>;
  listCoursesForLecturer(lecturerId: string): Promise<CourseRecord[]>;
  createCourse(input: {
    code: string;
    title: string;
    level: Level;
    semester: Semester;
  }): Promise<{ course?: CourseRecord; error?: string; statusCode?: number }>;
  deleteCourse(code: string): Promise<CourseRecord | null>;
}

export interface MaterialService {
  listAllMaterials(): Promise<MaterialRecord[]>;
  getMaterialById(id: string): Promise<MaterialRecord | null>;
  createMaterial(input: CreateMaterialInput): Promise<MaterialRecord>;
  updateMaterial(id: string, patch: UpdateMaterialInput): Promise<MaterialRecord | null>;
  deleteMaterial(id: string): Promise<boolean>;
  listSavedMaterialIds(userId: string): Promise<string[]>;
  saveMaterial(userId: string, materialId: string): Promise<SavedMaterialRecord>;
  unsaveMaterial(userId: string, materialId: string): Promise<boolean>;
}

export interface StorageService {
  savePrivateFile(storageKey: string, buffer: Buffer): Promise<{ sizeBytes: number }>;
  readPrivateFilePath(storageKey: string): Promise<string>;
  fileExists(storageKey: string): Promise<boolean>;
  deletePrivateFile(storageKey: string): Promise<void>;
}
