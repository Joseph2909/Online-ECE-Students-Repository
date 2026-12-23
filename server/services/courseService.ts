import fs from 'node:fs/promises';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PRIVATE_STORAGE_ROOT } from '../data/seed.ts';
import type { CourseRecord, CourseService, Level, Semester } from '../types.ts';
import { localDb } from './localStore.ts';

const COURSES_FILE_PATH = path.join(PRIVATE_STORAGE_ROOT, 'courses.json');
const DEFAULT_SUPABASE_URL = 'https://vrieeqwfyuujxgshtqob.supabase.co';

function getSupabaseAdminClient(): SupabaseClient | null {
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  if (!serviceKey) {
    return null;
  }
  const url = (process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL)
    .trim()
    .replace(/\/rest\/v1\/?$/i, '')
    .replace(/\/+$/, '');
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeCourseCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, ' ');
}

function sortCourses(courses: CourseRecord[]): CourseRecord[] {
  return courses.sort((a, b) => a.level - b.level || a.code.localeCompare(b.code));
}

class SyncedCourseService implements CourseService {
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  private async ensureInitialized(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    this.initPromise = (async () => {
      try {
        // 1. Try loading persisted courses from Supabase if service role key is configured
        const sbAdmin = getSupabaseAdminClient();
        if (sbAdmin) {
          const { data, error } = await sbAdmin
            .from('courses')
            .select('code, title, level, semester')
            .order('level', { ascending: true })
            .order('code', { ascending: true });

          if (!error && Array.isArray(data) && data.length > 0) {
            localDb.courses = sortCourses(
              data.map((row) => ({
                code: normalizeCourseCode(String(row.code)),
                title: String(row.title).trim(),
                level: Number(row.level) as Level,
                semester: (row.semester === 'Second' ? 'Second' : 'First') as Semester,
                lecturerId: '',
                lecturerName: 'Department Assigned',
              })),
            );
            await this.persistCoursesToDisk();
            this.initialized = true;
            return;
          }
        }

        // 2. Otherwise load persisted courses from local disk file if present
        const raw = await fs.readFile(COURSES_FILE_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          localDb.courses = sortCourses(
            parsed.map((c) => ({
              code: normalizeCourseCode(String(c.code || '')),
              title: String(c.title || '').trim(),
              level: Number(c.level || 100) as Level,
              semester: (c.semester === 'Second' ? 'Second' : 'First') as Semester,
              lecturerId: String(c.lecturerId || ''),
              lecturerName: String(c.lecturerName || 'Department Assigned'),
            })),
          );
        }
      } catch {
        // First run without courses.json uses seeded courses and writes them cleanly
        await this.persistCoursesToDisk();
      } finally {
        this.initialized = true;
      }
    })();

    await this.initPromise;
  }

  private async persistCoursesToDisk(): Promise<void> {
    await fs.mkdir(path.dirname(COURSES_FILE_PATH), { recursive: true });
    await fs.writeFile(
      COURSES_FILE_PATH,
      JSON.stringify(localDb.courses, null, 2),
      'utf8',
    );
  }

  async listCourses(): Promise<CourseRecord[]> {
    await this.ensureInitialized();
    return localDb.courses.map((c) => ({ ...c }));
  }

  async getCourseByCode(code: string): Promise<CourseRecord | null> {
    await this.ensureInitialized();
    const normalized = normalizeCourseCode(code);
    const course = localDb.courses.find(
      (c) => normalizeCourseCode(c.code) === normalized,
    );
    return course ? { ...course } : null;
  }

  async listCoursesForLecturer(lecturerId: string): Promise<CourseRecord[]> {
    await this.ensureInitialized();
    return localDb.courses
      .filter((c) => c.lecturerId === lecturerId)
      .map((c) => ({ ...c }));
  }

  async createCourse(input: {
    code: string;
    title: string;
    level: Level;
    semester: Semester;
  }): Promise<{ course?: CourseRecord; error?: string; statusCode?: number }> {
    await this.ensureInitialized();

    const code = normalizeCourseCode(input.code);
    const title = input.title.trim();
    if (!code || code.length < 3 || code.length > 20 || !/^[A-Z0-9 ]+$/.test(code)) {
      return {
        statusCode: 400,
        error: 'Course code must be 3–20 alphanumeric characters (e.g. ECE 405).',
      };
    }
    if (!title || title.length < 3) {
      return {
        statusCode: 400,
        error: 'Course title must be at least 3 characters.',
      };
    }

    const exists = localDb.courses.some(
      (c) => normalizeCourseCode(c.code) === code,
    );
    if (exists) {
      return {
        statusCode: 409,
        error: `Course ${code} already exists in the catalog.`,
      };
    }

    const record: CourseRecord = {
      code,
      title,
      level: input.level,
      semester: input.semester,
      lecturerId: '',
      lecturerName: 'Department Assigned',
    };

    localDb.courses.push(record);
    sortCourses(localDb.courses);
    await this.persistCoursesToDisk();

    const sbAdmin = getSupabaseAdminClient();
    if (sbAdmin) {
      const { error } = await sbAdmin.from('courses').upsert(
        {
          code: record.code,
          title: record.title,
          level: record.level,
          semester: record.semester,
        },
        { onConflict: 'code' },
      );
      if (error) {
        console.warn('[courseService] Supabase sync insert warning:', error.message);
      }
    }

    return { course: { ...record } };
  }

  async deleteCourse(code: string): Promise<CourseRecord | null> {
    await this.ensureInitialized();
    const normalized = normalizeCourseCode(code);
    const idx = localDb.courses.findIndex(
      (c) => normalizeCourseCode(c.code) === normalized,
    );
    if (idx === -1) {
      return null;
    }

    const [removed] = localDb.courses.splice(idx, 1);
    for (const user of localDb.users) {
      user.assignedCourses = user.assignedCourses.filter(
        (c) => normalizeCourseCode(c) !== normalized,
      );
    }
    await this.persistCoursesToDisk();

    const sbAdmin = getSupabaseAdminClient();
    if (sbAdmin) {
      const { error } = await sbAdmin
        .from('courses')
        .delete()
        .eq('code', removed.code);
      if (error) {
        console.warn('[courseService] Supabase sync delete warning:', error.message);
      }
    }

    return { ...removed };
  }
}

export const courseService: CourseService = new SyncedCourseService();
