import crypto from 'node:crypto';
import type {
  AuditAction,
  AuditCategory,
  AuditLogEntry,
  Role,
} from '../types.ts';
import { localDb } from './localStore.ts';

export interface RecordAuditInput {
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

class LocalAuditService {
  async recordEvent(input: RecordAuditInput): Promise<AuditLogEntry> {
    const entry: AuditLogEntry = {
      id: `audit-${crypto.randomUUID().slice(0, 10)}`,
      timestamp: new Date().toISOString(),
      actorId: input.actorId,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: input.action,
      category: input.category,
      targetType: input.targetType,
      targetId: input.targetId,
      targetLabel: input.targetLabel,
      details: input.details,
    };
    localDb.auditLogs.unshift(entry);
    return { ...entry };
  }

  async listEvents(filters?: {
    category?: AuditCategory | null;
    search?: string;
  }): Promise<AuditLogEntry[]> {
    const search = filters?.search?.trim().toLowerCase() || '';
    const category = filters?.category || null;

    return localDb.auditLogs
      .filter((entry) => {
        if (category && entry.category !== category) return false;
        if (search) {
          const hay =
            `${entry.actorName} ${entry.actorRole} ${entry.action} ${entry.targetLabel} ${entry.details}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .map((entry) => ({ ...entry }));
  }
}

export const auditService = new LocalAuditService();
