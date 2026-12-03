import type { PaginatedResponse } from '@/shared/types/api.types';
import type {
  AssignmentCandidateQuery,
  AssignmentFilterOptions,
  AssignmentHistoryEvent,
  AssignmentLecturer,
  AssignmentListQuery,
  AssignmentUpdate,
  LecturerAssignment,
} from '../types/lecturerAssignments.types';

const STORAGE_KEY = 'tthc.lecturer-assignments.demo.v1';

const options: AssignmentFilterOptions = {
  khoas: [
    { value: 'cntt', label: 'Khoa Công nghệ Thông tin' },
    { value: 'dvt', label: 'Khoa Điện tử Viễn thông' },
  ],
  forms: [
    { value: 'hoc-lai', label: 'Đơn học lại' },
    { value: 'bao-luu', label: 'Đơn bảo lưu' },
    { value: 'thuc-tap', label: 'Giấy giới thiệu thực tập' },
    { value: 'cap-the', label: 'Đơn cấp lại thẻ sinh viên' },
    { value: 'xac-nhan', label: 'Giấy xác nhận sinh viên' },
  ],
};

const lecturers: Record<string, AssignmentLecturer[]> = {
  cntt: [
    { giangVienId: 'gv-012', maGV: 'GV-CNTT-012', fullName: 'Trần Hoàng Nam', boMonName: 'Bộ môn Khoa học Máy tính' },
    { giangVienId: 'gv-027', maGV: 'GV-CNTT-027', fullName: 'Lê Thu Hà', boMonName: 'Bộ môn Khoa học Máy tính' },
    { giangVienId: 'gv-008', maGV: 'GV-CNTT-008', fullName: 'Nguyễn Minh Anh', boMonName: 'Bộ môn Khoa học Máy tính' },
  ],
  dvt: [
    { giangVienId: 'gv-019', maGV: 'GV-DVT-019', fullName: 'Phạm Hải Yến', boMonName: 'Bộ môn Điện tử' },
    { giangVienId: 'gv-021', maGV: 'GV-DVT-021', fullName: 'Vũ Đức Hoàng', boMonName: 'Bộ môn Điện tử' },
  ],
};

const formOrder = [0, 1, 2, 3, 0, 1, 4, 2, 4, 0];
const firstAssignees = [null, 2, 0, null, 1, null, 2, null, 0, null];
const initialRows: LecturerAssignment[] = Array.from({ length: 24 }, (_, i) => {
  const number = String(24 - i).padStart(3, '0');
  const form = options.forms[formOrder[i % formOrder.length]];
  const khoaId = i === 8 || i >= 14 ? 'dvt' : 'cntt';
  const assigneeIndex = firstAssignees[i % firstAssignees.length];
  const assignee = assigneeIndex === null ? null : lecturers[khoaId][assigneeIndex % lecturers[khoaId].length];
  return {
    fileId: `demo-${number}`,
    submissionCode: `TTHC-${number}`,
    formId: form.value,
    formName: form.label,
    khoaId,
    stepName: 'Kiểm tra hồ sơ',
    deadlineAt: `2026-12-${String(3 + Math.floor(i / 2)).padStart(2, '0')}T10:00:00+07:00`,
    assignee,
    stepOccurrenceId: `demo-${number}-review`,
    version: 1,
    allowedActions: assignee ? ['reassign', 'revoke'] : ['assign'],
  };
});

const initialHistory = Object.fromEntries(
  initialRows.filter((row) => row.assignee).map((row): [string, AssignmentHistoryEvent[]] => {
    if (row.fileId === 'demo-023') {
      return [row.fileId, [
        { id: 'demo-023-change', action: 'reassign', actorName: 'Quản trị viên', previousAssignee: lecturers.cntt[1], nextAssignee: row.assignee, createdAt: '2026-11-29T08:15:00+07:00', reason: 'Điều chỉnh lịch trực của bộ môn.' },
        { id: 'demo-023-create', action: 'assign', actorName: 'Quản trị viên', previousAssignee: null, nextAssignee: lecturers.cntt[1], createdAt: '2026-11-28T09:10:00+07:00' },
      ]];
    }
    return [row.fileId, [
      { id: `${row.fileId}-create`, action: 'assign', actorName: 'Quản trị viên', previousAssignee: null, nextAssignee: row.assignee, createdAt: '2026-11-29T08:00:00+07:00' },
    ]];
  }),
);

interface DemoState {
  rows: LecturerAssignment[];
  history: Record<string, AssignmentHistoryEvent[]>;
}

function readState(): DemoState {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return JSON.parse(stored) as DemoState;
  } catch {
    // The fixture is still usable when saved demo data cannot be read.
  }
  return { rows: initialRows, history: initialHistory };
}

export class AssignmentDemoConflict extends Error {}

async function waitForDemo(signal?: AbortSignal) {
  await new Promise((resolve) => window.setTimeout(resolve, 240));
  signal?.throwIfAborted();
}

function paginate<T>(rows: T[], page: number, limit: number): PaginatedResponse<T> {
  return {
    success: true,
    data: rows.slice((page - 1) * limit, page * limit),
    meta: { page, limit, total: rows.length, totalPages: Math.ceil(rows.length / limit) },
  };
}

const searchable = (value: string) =>
  value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd');

export const lecturerAssignmentsDemo = {
  async list(query: AssignmentListQuery, signal?: AbortSignal) {
    await waitForDemo(signal);
    const rows = readState().rows.filter((row) =>
      (!query.khoaId || row.khoaId === query.khoaId) &&
      (!query.formId || row.formId === query.formId) &&
      (!query.status || (row.assignee ? 'assigned' : 'unassigned') === query.status),
    );
    return paginate(rows, query.page, query.limit);
  },
  async candidates(fileId: string, query: AssignmentCandidateQuery, signal?: AbortSignal) {
    await waitForDemo(signal);
    const row = readState().rows.find((item) => item.fileId === fileId);
    if (!row) throw new AssignmentDemoConflict();
    const keyword = searchable(query.search.trim());
    const matches = lecturers[row.khoaId].filter((person) =>
      person.giangVienId !== row.assignee?.giangVienId &&
      searchable(`${person.maGV} ${person.fullName}`).includes(keyword),
    );
    return {
      ...paginate(matches, query.page, query.limit),
      step: { stepOccurrenceId: row.stepOccurrenceId, version: row.version },
    };
  },
  async history(fileId: string, signal?: AbortSignal) {
    await waitForDemo(signal);
    return readState().history[fileId] ?? [];
  },
  async save(fileId: string, update: AssignmentUpdate) {
    await waitForDemo();
    const state = readState();
    const row = state.rows.find((item) => item.fileId === fileId);
    if (!row || row.stepOccurrenceId !== update.stepOccurrenceId || row.version !== update.version) {
      throw new AssignmentDemoConflict();
    }
    if ((row.assignee?.giangVienId ?? null) === update.giangVienId) return;
    const reason = update.reason?.trim();
    if (row.assignee && (!reason || reason.length < 5 || reason.length > 500)) {
      throw new Error('Vui lòng nhập lý do từ 5 đến 500 ký tự.');
    }
    const assignee = lecturers[row.khoaId].find((person) => person.giangVienId === update.giangVienId) ?? null;
    if (update.giangVienId && !assignee) throw new Error('Giảng viên không thuộc phạm vi hồ sơ.');
    const event: AssignmentHistoryEvent = {
      id: `${fileId}-${row.version + 1}`,
      action: !assignee ? 'revoke' : row.assignee ? 'reassign' : 'assign',
      actorName: 'Quản trị viên',
      previousAssignee: row.assignee,
      nextAssignee: assignee,
      createdAt: new Date().toISOString(),
      reason,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      rows: state.rows.map((item) => item.fileId === fileId
        ? { ...row, assignee, version: row.version + 1, allowedActions: assignee ? ['reassign', 'revoke'] : ['assign'] }
        : item),
      history: { ...state.history, [fileId]: [event, ...(state.history[fileId] ?? [])] },
    }));
  },
  async filterOptions() {
    return options;
  },
};
