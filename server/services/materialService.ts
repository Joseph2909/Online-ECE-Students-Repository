import crypto from 'node:crypto';
import path from 'node:path';
import type {
  CreateMaterialInput,
  MaterialRecord,
  MaterialService,
  SavedMaterialRecord,
  UpdateMaterialInput,
} from '../types.ts';
import { localDb } from './localStore.ts';
import { storageService } from './storageService.ts';

class LocalMaterialService implements MaterialService {
  async listAllMaterials(): Promise<MaterialRecord[]> {
    return [...localDb.materials]
      .sort((a, b) => b.uploadDate.localeCompare(a.uploadDate))
      .map((m) => ({ ...m }));
  }

  async getMaterialById(id: string): Promise<MaterialRecord | null> {
    const found = localDb.materials.find((m) => m.id === id);
    return found ? { ...found } : null;
  }

  async createMaterial(input: CreateMaterialInput): Promise<MaterialRecord> {
    const id = `mat-${crypto.randomUUID().slice(0, 10)}`;
    const safeExt = path.extname(input.fileName).replace(/[^a-zA-Z0-9.]/g, '') || '.pdf';
    const safeCourse = input.courseCode.replace(/[^a-zA-Z0-9]/g, '');
    const storageKey = `${input.contentType}/${safeCourse}_${id}${safeExt}`;

    const { sizeBytes } = await storageService.savePrivateFile(storageKey, input.fileBuffer);

    const record: MaterialRecord = {
      id,
      title: input.title.trim(),
      courseCode: input.courseCode.trim().toUpperCase(),
      courseTitle: input.courseTitle.trim(),
      level: input.level,
      semester: input.semester,
      session: input.session.trim(),
      contentType: input.contentType,
      uploaderId: input.uploaderId,
      uploaderName: input.uploaderName,
      uploaderIsFormerLecturer: false,
      uploadDate: new Date().toISOString().slice(0, 10),
      approvalStatus: input.approvalStatus ?? 'pending',
      isHidden: false,
      fileName: path.basename(input.fileName),
      mimeType: input.mimeType || 'application/pdf',
      fileSizeBytes: sizeBytes,
      storageKey,
    };

    localDb.materials.unshift(record);
    return { ...record };
  }

  async updateMaterial(
    id: string,
    patch: UpdateMaterialInput,
  ): Promise<MaterialRecord | null> {
    const target = localDb.materials.find((m) => m.id === id);
    if (!target) {
      return null;
    }

    if (typeof patch.title === 'string' && patch.title.trim().length > 0) {
      target.title = patch.title.trim();
    }
    if (typeof patch.courseCode === 'string' && patch.courseCode.trim().length > 0) {
      target.courseCode = patch.courseCode.trim().toUpperCase();
    }
    if (typeof patch.courseTitle === 'string' && patch.courseTitle.trim().length > 0) {
      target.courseTitle = patch.courseTitle.trim();
    }
    if (patch.level) {
      target.level = patch.level;
    }
    if (patch.contentType) {
      target.contentType = patch.contentType;
    }
    if (patch.approvalStatus) {
      target.approvalStatus = patch.approvalStatus;
    }
    if (typeof patch.isHidden === 'boolean') {
      target.isHidden = patch.isHidden;
    }
    if (patch.semester) {
      target.semester = patch.semester;
    }
    if (typeof patch.session === 'string' && patch.session.trim().length > 0) {
      target.session = patch.session.trim();
    }

    return { ...target };
  }

  async deleteMaterial(id: string): Promise<boolean> {
    const idx = localDb.materials.findIndex((m) => m.id === id);
    if (idx === -1) {
      return false;
    }
    const [removed] = localDb.materials.splice(idx, 1);
    localDb.savedMaterials = localDb.savedMaterials.filter((s) => s.materialId !== id);
    if (removed) {
      await storageService.deletePrivateFile(removed.storageKey);
    }
    return true;
  }

  async listSavedMaterialIds(userId: string): Promise<string[]> {
    return localDb.savedMaterials
      .filter((s) => s.userId === userId)
      .map((s) => s.materialId);
  }

  async saveMaterial(userId: string, materialId: string): Promise<SavedMaterialRecord> {
    const existing = localDb.savedMaterials.find(
      (s) => s.userId === userId && s.materialId === materialId,
    );
    if (existing) {
      return { ...existing };
    }
    const record: SavedMaterialRecord = {
      userId,
      materialId,
      savedAt: new Date().toISOString(),
    };
    localDb.savedMaterials.push(record);
    return { ...record };
  }

  async unsaveMaterial(userId: string, materialId: string): Promise<boolean> {
    const before = localDb.savedMaterials.length;
    localDb.savedMaterials = localDb.savedMaterials.filter(
      (s) => !(s.userId === userId && s.materialId === materialId),
    );
    return localDb.savedMaterials.length < before;
  }
}

export const materialService: MaterialService = new LocalMaterialService();
