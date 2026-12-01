import { isAxiosError } from 'axios';
import { organizationApi } from '@/features/organization/services/organizationApi';
import { axiosInstance } from '@/services/api/axiosInstance';
import { API_ENDPOINTS } from '@/shared/constants/apiEndpoints';
import type { ApiResponse, PaginatedResponse } from '@/shared/types/api.types';
import type {
  AssignmentCandidateQuery,
  AssignmentHistoryEvent,
  AssignmentLecturer,
  AssignmentListQuery,
  AssignmentUpdate,
  LecturerAssignment,
} from '../types/lecturerAssignments.types';
import { AssignmentDemoConflict, lecturerAssignmentsDemo } from './lecturerAssignmentsDemo';
import { workflowsApi } from './workflowsApi';

const workflows = API_ENDPOINTS.WORKFLOWS;
const assignmentUrl = (fileId: string) => `${workflows}/${encodeURIComponent(fileId)}/assignment`;

const liveAssignments = {
  async list(params: AssignmentListQuery, signal?: AbortSignal) {
    const response = await axiosInstance.get<PaginatedResponse<LecturerAssignment>>(
      `${workflows}/assignments`, { params, signal },
    );
    return response.data;
  },
  async candidates(fileId: string, params: AssignmentCandidateQuery, signal?: AbortSignal) {
    const response = await axiosInstance.get<PaginatedResponse<AssignmentLecturer>>(
      `${assignmentUrl(fileId)}/candidates`, { params, signal },
    );
    return response.data;
  },
  async history(fileId: string, signal?: AbortSignal) {
    const response = await axiosInstance.get<ApiResponse<AssignmentHistoryEvent[]>>(
      `${assignmentUrl(fileId)}/history`, { signal },
    );
    return response.data.data;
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
