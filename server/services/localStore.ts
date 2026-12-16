import {
  buildSeedMaterials,
  SEED_COURSES,
  SEED_SAVED_MATERIALS,
  SEED_USERS,
} from '../data/seed.ts';
import type {
  AuditLogEntry,
  CourseRecord,
  MaterialRecord,
  SavedMaterialRecord,
  UserRecord,
} from '../types.ts';

export interface LocalDatabaseState {
  users: UserRecord[];
  courses: CourseRecord[];
  materials: MaterialRecord[];
  savedMaterials: SavedMaterialRecord[];
  auditLogs: AuditLogEntry[];
}

export const localDb: LocalDatabaseState = {
  users: SEED_USERS.map((u) => ({ ...u, assignedCourses: [...u.assignedCourses] })),
  courses: SEED_COURSES.map((c) => ({ ...c })),
  materials: buildSeedMaterials(),
  savedMaterials: SEED_SAVED_MATERIALS.map((s) => ({ ...s })),
  auditLogs: [
    {
      id: 'audit-seed-1',
      timestamp: '2026-11-05T09:15:00.000Z',
      actorId: 'user-admin-env',
      actorName: 'Departmental Administrator',
      actorRole: 'admin',
      action: 'material_approved',
      category: 'approval',
      targetType: 'material',
      targetId: 'mat-ece301-pq-01',
      targetLabel: 'ECE 301 — 2024/2025 First Semester Examination Past Question',
      details: 'Approved past question for student access.',
    },
    {
      id: 'audit-seed-2',
      timestamp: '2026-11-06T11:30:00.000Z',
      actorId: 'user-lecturer-1',
      actorName: 'Engr. Dr. Osahon Igbinovia',
      actorRole: 'lecturer',
      action: 'marking_scheme_uploaded',
      category: 'restricted_access',
      targetType: 'material',
      targetId: 'mat-ece301-scheme-01',
      targetLabel: 'ECE 301 — 2024/2025 Exam Official Marking Scheme & Rubric',
      details: 'Lecturer uploaded marking scheme for ECE 301.',
    },
  ],
};
