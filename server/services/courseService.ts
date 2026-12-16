import type { CourseRecord, CourseService } from '../types.ts';
import { localDb } from './localStore.ts';

class LocalCourseService implements CourseService {
  async listCourses(): Promise<CourseRecord[]> {
    return localDb.courses.map((c) => ({ ...c }));
  }

  async getCourseByCode(code: string): Promise<CourseRecord | null> {
    const normalized = code.trim().toUpperCase();
    const course = localDb.courses.find((c) => c.code.toUpperCase() === normalized);
    return course ? { ...course } : null;
  }

  async listCoursesForLecturer(lecturerId: string): Promise<CourseRecord[]> {
    return localDb.courses
      .filter((c) => c.lecturerId === lecturerId)
      .map((c) => ({ ...c }));
  }
}

export const courseService: CourseService = new LocalCourseService();
