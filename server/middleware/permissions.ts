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
    if (material.isHidden) {
      return {
        allowed: false,
        reason: 'This material is not available to student accounts.',
      };
    }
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
        reason: 'This material is not available to student accounts.',
      };
    }
    return {
      allowed: false,
      reason: 'This material is not available to student accounts.',
    };
  }

  if (user.role === 'lecturer') {
    if (user.assignedCourses.includes(material.courseCode)) {
      return {
        allowed: true,
        reason: `Lecturer is assigned to ${material.courseCode}.`,
      };
    }
    if (material.isHidden) {
      return {
        allowed: false,
        reason: 'This material has been hidden by the department administrator.',
      };
    }
    if (material.contentType === 'lecture_notes') {
      return {
        allowed: true,
        reason: 'Lecturers may view lecture notes across ECE courses.',
      };
    }
    if (material.contentType === 'past_questions') {
      if (material.approvalStatus === 'approved') {
        return {
          allowed: true,
          reason: 'Lecturers may view approved past questions across ECE courses.',
        };
      }
      return {
        allowed: false,
        reason: 'Pending or rejected past questions are restricted to the course lecturer and admin.',
      };
    }
    return {
      allowed: false,
      reason: `Marking schemes and results are restricted to the lecturer assigned to ${material.courseCode}.`,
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

export function canDownloadMaterial(
  user: PublicUser,
  material: MaterialRecord,
): PermissionDecision {
  const viewCheck = canViewMaterial(user, material);
  if (!viewCheck.allowed) {
    return viewCheck;
  }
  if (
    user.role === 'admin' &&
    (material.contentType === 'marking_schemes' ||
      material.contentType === 'results')
  ) {
    return {
      allowed: false,
      reason:
        'Admin access to marking schemes and results is strictly view-only. Downloading is not permitted.',
    };
  }
  return {
    allowed: true,
    reason: viewCheck.reason,
  };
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
      canSaveMaterials: true,
      summary:
        'Browse, preview, download, and save lecture notes and approved past questions to your study dashboard.',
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
      summary: `View lecture notes and approved past questions; upload, edit, approve past questions, and manage marking schemes & results strictly for your assigned courses (${user.assignedCourses.join(', ') || 'none'}).`,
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
      'Approve, reject, or delete lecturer accounts; manage, hide, or delete lecture notes and past questions; view-only audit of marking schemes and results.',
  };
}
