import fs from 'node:fs/promises';
import path from 'node:path';
import { PRIVATE_STORAGE_ROOT } from '../data/seed.ts';
import type { StorageService } from '../types.ts';

function resolveConfinedPath(storageKey: string): string {
  const normalizedKey = storageKey.replace(/^\/+/, '');
  const resolved = path.resolve(PRIVATE_STORAGE_ROOT, normalizedKey);
  if (!resolved.startsWith(PRIVATE_STORAGE_ROOT + path.sep)) {
    throw new Error('Access outside private storage directory is prohibited');
  }
  return resolved;
}

class LocalStorageService implements StorageService {
  async savePrivateFile(
    storageKey: string,
    buffer: Buffer,
  ): Promise<{ sizeBytes: number }> {
    const targetPath = resolveConfinedPath(storageKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);
    return { sizeBytes: buffer.length };
  }

  async readPrivateFilePath(storageKey: string): Promise<string> {
    const targetPath = resolveConfinedPath(storageKey);
    await fs.access(targetPath);
    return targetPath;
  }

  async fileExists(storageKey: string): Promise<boolean> {
    try {
      const targetPath = resolveConfinedPath(storageKey);
      await fs.access(targetPath);
      return true;
    } catch {
      return false;
    }
  }

  async deletePrivateFile(storageKey: string): Promise<void> {
    const targetPath = resolveConfinedPath(storageKey);
    await fs.rm(targetPath, { force: true });
  }
}

export const storageService: StorageService = new LocalStorageService();
