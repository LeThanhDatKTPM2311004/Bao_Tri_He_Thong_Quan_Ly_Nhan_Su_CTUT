export type AssignmentStatus = 'assigned' | 'unassigned';
export type AssignmentAction = 'assign' | 'reassign' | 'revoke';

export interface AssignmentLecturer {
  giangVienId: string;
  maGV: string;
  fullName: string;
  boMonName: string;
}

export interface LecturerAssignment {
  fileId: string;
  submissionCode: string;
  formId: string;
  formName: string;
  khoaId: string;
  stepName: string;
  deadlineAt: string | null;
  assignee: AssignmentLecturer | null;
  stepOccurrenceId: string;
  version: number;
  allowedActions: AssignmentAction[];
}

export interface AssignmentHistoryEvent {
  id: string;
  action: AssignmentAction;
  actorName: string;
  previousAssignee: AssignmentLecturer | null;
  nextAssignee: AssignmentLecturer | null;
  createdAt: string;
  reason?: string;
}

export interface AssignmentFilters {
  khoaId?: string;
  formId?: string;
  status?: AssignmentStatus;
}

export interface AssignmentFilterOptions {
  khoas: { value: string; label: string }[];
  forms: { value: string; label: string }[];
}

export interface AssignmentListQuery extends AssignmentFilters {
  page: number;
  limit: number;
}

export interface AssignmentCandidateQuery {
  search: string;
  page: number;
  limit: number;
}

export interface AssignmentUpdate {
  giangVienId: string | null;
  stepOccurrenceId: string;
  version: number;
  reason?: string;
}
