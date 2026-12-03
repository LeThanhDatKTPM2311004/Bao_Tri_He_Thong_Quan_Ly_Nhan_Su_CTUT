import { isAxiosError } from 'axios';
import { organizationApi } from '@/features/organization/services/organizationApi';
import { axiosInstance } from '@/services/api/axiosInstance';
import { API_ENDPOINTS } from '@/shared/constants/apiEndpoints';
import type { ApiResponse, PaginatedResponse } from '@/shared/types/api.types';
import type {
  AssignmentAction,
  AssignmentCandidateQuery,
  AssignmentHistoryEvent,
  AssignmentLecturer,
  AssignmentListQuery,
  AssignmentStepVersion,
  AssignmentUpdate,
  LecturerAssignment,
} from '../types/lecturerAssignments.types';
import { AssignmentDemoConflict, lecturerAssignmentsDemo } from './lecturerAssignmentsDemo';
import { workflowsApi } from './workflowsApi';

const workflows = API_ENDPOINTS.WORKFLOWS;
const assignmentUrl = (fileId: string) => `${workflows}/${encodeURIComponent(fileId)}/assignment`;

type AssignmentPage<T> = Pick<PaginatedResponse<T>, 'data' | 'meta'>;

interface AssignmentItemDto {
  fileId: string;
  submissionCode: string;
  formName: string;
  khoaId: string;
  currentStepName: string;
  deadlineAt: string | null;
  assignee: AssignmentLecturer | null;
  assignment: AssignmentStepVersion;
}

type AssignmentCandidatePage = AssignmentPage<AssignmentLecturer> & { step: AssignmentStepVersion };

type HistoryPerson = { fullName?: string; email?: string } | null;

interface AssignmentHistoryDto {
  _id: string;
  action: 'assigned' | 'reassigned' | 'revoked';
  actorUserId: HistoryPerson;
  previousUserId: HistoryPerson;
  nextUserId: HistoryPerson;
  previousGiangVienId: HistoryPerson;
  nextGiangVienId: HistoryPerson;
  createdAt: string;
  reason?: string;
}

const historyActions: Record<AssignmentHistoryDto['action'], AssignmentAction> = {
  assigned: 'assign',
  reassigned: 'reassign',
  revoked: 'revoke',
};

const personName = (person: HistoryPerson) => person?.fullName || person?.email;
const historyAssignee = (user: HistoryPerson, lecturer: HistoryPerson) => {
  const fullName = lecturer?.fullName || personName(user);
  return fullName ? { fullName } : null;
};

const liveAssignments = {
  async list({ status, ...query }: AssignmentListQuery, signal?: AbortSignal): Promise<PaginatedResponse<LecturerAssignment>> {
    const response = await axiosInstance.get<ApiResponse<AssignmentPage<AssignmentItemDto>>>(
      `${workflows}/assignments`, { params: { ...query, assignmentStatus: status }, signal },
    );
    const { success, data: { data, meta } } = response.data;
    return {
      success,
      meta,
      data: data.map(({ currentStepName, assignment, ...item }) => ({
        ...item,
        stepName: currentStepName,
        stepOccurrenceId: assignment.stepOccurrenceId,
        version: assignment.version,
        allowedActions: item.assignee ? ['reassign', 'revoke'] : ['assign'],
      })),
    };
  },
  async candidates(fileId: string, params: AssignmentCandidateQuery, signal?: AbortSignal) {
    const response = await axiosInstance.get<ApiResponse<AssignmentCandidatePage>>(
      `${assignmentUrl(fileId)}/candidates`, { params, signal },
    );
    return response.data.data;
  },
  async history(fileId: string, signal?: AbortSignal): Promise<AssignmentHistoryEvent[]> {
    const response = await axiosInstance.get<ApiResponse<AssignmentHistoryDto[]>>(
      `${assignmentUrl(fileId)}/history`, { signal },
    );
    return response.data.data.map((entry) => ({
      id: entry._id,
      action: historyActions[entry.action],
      actorName: personName(entry.actorUserId) || 'Quản trị viên',
      previousAssignee: historyAssignee(entry.previousUserId, entry.previousGiangVienId),
      nextAssignee: historyAssignee(entry.nextUserId, entry.nextGiangVienId),
      createdAt: entry.createdAt,
      reason: entry.reason,
    })).reverse();
  },
  async save(fileId: string, payload: AssignmentUpdate) {
    await axiosInstance.put(assignmentUrl(fileId), payload, { skipGlobalLoading: true });
  },
  async filterOptions() {
    const [khoas, forms] = await Promise.all([
      organizationApi.khoas.all(),
      workflowsApi.listFormConfigs(),
    ]);
    return {
      khoas: khoas.data.data.map((khoa) => ({ value: khoa._id, label: khoa.name })),
      forms: forms.data.data.map((form) => ({ value: form.formId, label: form.formName })),
    };
  },
};

export const isAssignmentsDemo = import.meta.env.DEV && import.meta.env.VITE_ASSIGNMENTS_DEMO === 'true';
export const lecturerAssignmentsApi = isAssignmentsDemo ? lecturerAssignmentsDemo : liveAssignments;

export const isAssignmentConflict = (error: unknown) =>
  error instanceof AssignmentDemoConflict || (isAxiosError(error) && error.response?.status === 409);
