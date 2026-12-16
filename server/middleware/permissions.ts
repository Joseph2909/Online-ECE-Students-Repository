import type {
  ContentType,
  MaterialRecord,
  PublicUser,
  RoleCapabilities,
} from '../types.ts';

export interface PermissionDecision {
  allowed: boolean;
  reason: string;
}

export function canViewMaterial(
  user: PublicUser,
  material: MaterialRecord,
): PermissionDecision {
  if (user.accountStatus !== 'approved') {
    return { allowed: false, reason: 'Account is not approved for repository access.' };
  }
  if (user.role === 'student') {
    if (material.contentType === 'lecture_notes') {
      return { allowed: true, reason: 'Students may view and download lecture notes.' };
    }
    if (material.contentType === 'past_questions') {
      if (material.approvalStatus === 'approved') {
        return {
          allowed: true,
          reason: 'Students may view and download approved past questions.',
        };
      }
      return {
        allowed: false,
        reason: 'Students may only access approved past questions.',
      };
    }
    return {
      allowed: false,
      reason: 'Students have no access to marking schemes or results.',
    };
  }

  if (user.role === 'lecturer') {
    if (user.assignedCourses.includes(material.courseCode)) {
      return {
        allowed: true,
        reason: `Lecturer owns course ${material.courseCode}.`,
      };
    }
    return {
      allowed: false,
      reason: `Lecturers can only access materials for their own assigned courses (${user.assignedCourses.join(', ') || 'none'}).`,
    };
  }

  if (user.role === 'admin') {
    if (
      material.contentType === 'marking_schemes' ||
      material.contentType === 'results'
    ) {
      return {
        allowed: true,
        reason: 'Admin has view-only audit access to marking schemes and results.',
      };
    }
    return {
      allowed: true,
      reason: 'Admin can view and manage lecture notes and past questions.',
    };
  }

  return { allowed: false, reason: 'Unrecognized role.' };
}

export function canSaveMaterial(
  user: PublicUser,
  material: MaterialRecord,
): PermissionDecision {
  if (user.accountStatus !== 'approved') {
    return { allowed: false, reason: 'Account is not approved for repository access.' };
  }
  if (user.role !== 'student') {
    return {
      allowed: false,
      reason: 'Only students maintain personal saved material bookmarks.',
    };
  }
  const viewCheck = canViewMaterial(user, material);
  if (!viewCheck.allowed) {
    return {
      allowed: false,
      reason: viewCheck.reason,
    };
  }
  return {
    allowed: true,
    reason: 'Students may save lecture notes and approved past questions.',
  };
}

export function canUploadToCourse(
  user: PublicUser,
  courseCode: string,
  contentType: ContentType,
): PermissionDecision {
  if (user.accountStatus !== 'approved') {
    return { allowed: false, reason: 'Account is not approved for repository access.' };
  }
  const normalizedCode = courseCode.trim().toUpperCase();

  if (user.role === 'student') {
    return {
      allowed: false,
      reason: 'Students cannot upload repository materials.',
    };
  }

  if (user.role === 'lecturer') {
    if (!user.assignedCourses.includes(normalizedCode)) {
      return {
        allowed: false,
        reason: `Lecturers may only upload files for their own assigned courses. ${normalizedCode} is not assigned to you.`,
      };
    }
    return {
      allowed: true,
      reason: `Lecturer is assigned to ${normalizedCode}.`,
    };
  }

  if (user.role === 'admin') {
    if (contentType === 'marking_schemes' || contentType === 'results') {
      return {
        allowed: false,
        reason: 'Admin has view-only audit access to marking schemes and results and cannot upload or modify them.',
      };
    }
    return {
      allowed: true,
      reason: 'Admin may upload lecture notes and past questions.',
    };
  }

  return { allowed: false, reason: 'Unrecognized role.' };
}

export function canManageMaterial(
  user: PublicUser,
  material: MaterialRecord,
): PermissionDecision {
  if (user.accountStatus !== 'approved') {
    return { allowed: false, reason: 'Account is not approved for repository access.' };
  }
  if (user.role === 'student') {
    return {
      allowed: false,
      reason: 'Students cannot modify or delete repository materials.',
    };
  }

  if (user.role === 'lecturer') {
    if (!user.assignedCourses.includes(material.courseCode)) {
      return {
        allowed: false,
        reason: `Lecturers may only manage files for their own courses. ${material.courseCode} belongs to another lecturer.`,
      };
    }
    return {
      allowed: true,
      reason: `Lecturer may manage files in assigned course ${material.courseCode}.`,
    };
  }

  if (user.role === 'admin') {
    if (
      material.contentType === 'marking_schemes' ||
      material.contentType === 'results'
    ) {
      return {
        allowed: false,
        reason: 'Admin access to marking schemes and results is strictly view-only audit.',
      };
    }
    return {
      allowed: true,
      reason: 'Admin may manage lecture notes and past questions.',
    };
  }

  return { allowed: false, reason: 'Unrecognized role.' };
}

export function getRoleCapabilities(user: PublicUser): RoleCapabilities {
  if (user.role === 'student') {
    return {
      role: 'student',
      canViewLectureNotes: true,
      canViewApprovedPastQuestions: true,
      canViewUnapprovedPastQuestions: false,
      canViewMarkingSchemes: false,
      canViewResults: false,
      canUploadOwnCoursesOnly: false,
      canManageAllNotesAndPastQuestions: false,
      canMutateMarkingSchemesOrResults: false,
      canSaveMaterials: true,
      summary:
        'View, download, and save lecture notes and approved past questions. No access to marking schemes, results, or unapproved past questions.',
    };
  }

  if (user.role === 'lecturer') {
    return {
      role: 'lecturer',
      canViewLectureNotes: true,
      canViewApprovedPastQuestions: true,
      canViewUnapprovedPastQuestions: true,
      canViewMarkingSchemes: true,
      canViewResults: true,
      canUploadOwnCoursesOnly: true,
      canManageAllNotesAndPastQuestions: false,
      canMutateMarkingSchemesOrResults: true,
      canSaveMaterials: false,
      summary: `Upload and manage all content types strictly within your assigned courses (${user.assignedCourses.join(', ') || 'none'}).`,
    };
  }

  return {
    role: 'admin',
    canViewLectureNotes: true,
    canViewApprovedPastQuestions: true,
    canViewUnapprovedPastQuestions: true,
    canViewMarkingSchemes: true,
    canViewResults: true,
    canUploadOwnCoursesOnly: false,
    canManageAllNotesAndPastQuestions: true,
    canMutateMarkingSchemesOrResults: false,
    canSaveMaterials: false,
    summary:
      'Manage lecture notes and past questions across all ECE courses. View-only audit access to marking schemes and results.',
  };
}
