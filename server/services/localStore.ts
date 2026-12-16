import {
  buildSeedMaterials,
  SEED_COURSES,
  SEED_SAVED_MATERIALS,
  SEED_USERS,
} from '../data/seed.ts';
import type {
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
}

export const localDb: LocalDatabaseState = {
  users: SEED_USERS.map((u) => ({ ...u, assignedCourses: [...u.assignedCourses] })),
  courses: SEED_COURSES.map((c) => ({ ...c })),
  materials: buildSeedMaterials(),
  savedMaterials: SEED_SAVED_MATERIALS.map((s) => ({ ...s })),
};
