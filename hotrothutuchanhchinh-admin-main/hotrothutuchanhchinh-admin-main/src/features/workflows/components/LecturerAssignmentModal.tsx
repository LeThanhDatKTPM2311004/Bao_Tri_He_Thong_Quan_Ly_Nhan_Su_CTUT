import { useEffect, useState } from 'react';
import { Alert, Button, Empty, Input, Modal, Pagination, Radio, Skeleton, Timeline } from 'antd';
import { HistoryOutlined, InboxOutlined, LoadingOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { useDebounce } from '@/shared/hooks/useDebounce';
import type { PaginatedResponse } from '@/shared/types/api.types';
import { formatDate } from '@/shared/utils/formatDate';
import { getApiErrorMessage } from '@/shared/utils/getApiErrorMessage';
import { isAssignmentConflict, lecturerAssignmentsApi } from '../services/lecturerAssignmentsApi';
import type {
  AssignmentAction,
  AssignmentHistoryEvent,
  AssignmentLecturer,
  LecturerAssignment,
} from '../types/lecturerAssignments.types';
import { LecturerAssignmentStatus } from './LecturerAssignmentStatus';

const CANDIDATES_PER_PAGE = 5;

const actionLabels: Record<AssignmentAction, string> = {
  assign: 'Giao lần đầu',
  reassign: 'Đổi người',
  revoke: 'Thu hồi',
};

interface LecturerAssignmentModalProps {
  assignment: LecturerAssignment;
  onClose: () => void;
  onSaved: (action: AssignmentAction) => void;
  onReload: (fileId: string) => Promise<void>;
}

function HistoryEntry({ event }: { event: AssignmentHistoryEvent }) {
  const timestamp = new Date(event.createdAt);
  const time = timestamp.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const people = event.action === 'reassign'
    ? `${event.previousAssignee?.fullName ?? '—'} → ${event.nextAssignee?.fullName ?? '—'}`
    : event.action === 'assign'
      ? `${event.actorName} giao cho ${event.nextAssignee?.fullName ?? '—'}`
      : `${event.actorName} thu hồi phân công của ${event.previousAssignee?.fullName ?? '—'}`;
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <span className="font-semibold">{actionLabels[event.action]}</span>
        <time className="text-xs text-[var(--app-text-muted)]" dateTime={event.createdAt}>
          {formatDate(timestamp)} {time}
        </time>
      </div>
      <p className="mb-0 mt-0.5">{people}</p>
      {event.reason && (
        <p className="mb-0 mt-0.5 break-words text-xs text-[var(--app-text-muted)]">
          {event.action === 'reassign' ? `${event.actorName} · ` : ''}{event.reason}
        </p>
      )}
    </div>
  );
}

export function LecturerAssignmentModal({ assignment, onClose, onSaved, onReload }: LecturerAssignmentModalProps) {
  const [mode, setMode] = useState<'assignment' | 'revoke' | 'conflict'>('assignment');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search.trim(), 300);
  const [candidatePage, setCandidatePage] = useState(1);
  const [selectedLecturer, setSelectedLecturer] = useState<AssignmentLecturer>();
  const [candidates, setCandidates] = useState<Pick<PaginatedResponse<AssignmentLecturer>, 'data' | 'meta'>>();
  const [candidatesLoading, setCandidatesLoading] = useState(true);
  const [candidateError, setCandidateError] = useState('');
  const [candidateRetry, setCandidateRetry] = useState(0);
  const [history, setHistory] = useState<AssignmentHistoryEvent[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const [historyRetry, setHistoryRetry] = useState(0);
  const [reason, setReason] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [reasonInvalid, setReasonInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const { fileId, assignee, stepOccurrenceId, version } = assignment;
  const canChoose = assignment.allowedActions.includes(assignee ? 'reassign' : 'assign');
  const canRevoke = Boolean(assignee) && assignment.allowedActions.includes('revoke');
  const searching = candidatesLoading || search.trim() !== debouncedSearch;

  useEffect(() => {
    if (!canChoose) return;
    const request = new AbortController();
    setCandidatesLoading(true);
    setCandidateError('');
    void lecturerAssignmentsApi.candidates(fileId, {
      search: debouncedSearch, page: candidatePage, limit: CANDIDATES_PER_PAGE,
    }, request.signal).then((response) => {
      if (request.signal.aborted) return;
      if (response.step.stepOccurrenceId !== stepOccurrenceId || response.step.version !== version) {
        setMode('conflict');
        return;
      }
      setCandidates(response);
    }).catch((error: unknown) => {
      if (request.signal.aborted) return;
      if (isAssignmentConflict(error)) setMode('conflict');
      else setCandidateError(getApiErrorMessage(error, 'Không thể tải danh sách giảng viên.'));
    }).finally(() => {
      if (!request.signal.aborted) setCandidatesLoading(false);
    });
    return () => request.abort();
  }, [fileId, stepOccurrenceId, version, canChoose, debouncedSearch, candidatePage, candidateRetry]);

  useEffect(() => {
    const request = new AbortController();
    setHistoryLoading(true);
    setHistoryError(false);
    void lecturerAssignmentsApi.history(fileId, request.signal).then((events) => {
      if (!request.signal.aborted) setHistory(events);
    }).catch(() => {
      if (!request.signal.aborted) setHistoryError(true);
    }).finally(() => {
      if (!request.signal.aborted) setHistoryLoading(false);
    });
    return () => request.abort();
  }, [fileId, historyRetry]);

  const submit = async (action: AssignmentAction) => {
    if (busy || !assignment.allowedActions.includes(action)) return;
    if (action !== 'revoke' && (searching || candidateError)) return;
    const giangVienId = action === 'revoke' ? null : selectedLecturer?.giangVienId;
    if (giangVienId === undefined) return;
    const cleanReason = (action === 'revoke' ? revokeReason : reason).trim();
    if (action !== 'assign' && (cleanReason.length < 5 || cleanReason.length > 500)) {
      setReasonInvalid(true);
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      await lecturerAssignmentsApi.save(fileId, {
        giangVienId,
        stepOccurrenceId,
        version,
        ...(action !== 'assign' && { reason: cleanReason }),
      });
      onSaved(action);
    } catch (error) {
      if (isAssignmentConflict(error)) setMode('conflict');
      else setActionError(getApiErrorMessage(error, 'Không thể lưu phân công.'));
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => {
    setBusy(true);
    setActionError('');
    try {
      await onReload(fileId);
      setMode('assignment');
      setSelectedLecturer(undefined);
      setReason('');
      setRevokeReason('');
      setReasonInvalid(false);
      setCandidateRetry((value) => value + 1);
      setHistoryRetry((value) => value + 1);
    } catch (error) {
      setActionError(getApiErrorMessage(error, 'Không thể tải lại hồ sơ.'));
    } finally {
      setBusy(false);
    }
  };

  const changeMode = (next: 'assignment' | 'revoke') => {
    setMode(next);
    setActionError('');
    setReasonInvalid(false);
  };

  const reasonField = (revoke: boolean) => (
    <div className="mt-4">
      <label htmlFor="assignment-reason" className="mb-2 block font-semibold">
        {revoke ? 'Lý do thu hồi' : 'Lý do'} <span className="text-red-600" aria-hidden="true">*</span>
      </label>
      <Input.TextArea
        id="assignment-reason"
        value={revoke ? revokeReason : reason}
        rows={revoke ? 3 : 2}
        maxLength={500}
        disabled={busy}
        status={reasonInvalid ? 'error' : undefined}
        aria-required="true"
        aria-invalid={reasonInvalid}
        aria-describedby="assignment-reason-hint"
        placeholder={revoke ? 'Nhập lý do thu hồi phân công' : 'Nhập lý do đổi người kiểm tra'}
        onChange={(event) => {
          if (revoke) setRevokeReason(event.target.value);
          else setReason(event.target.value);
          if (event.target.value.trim().length >= 5) setReasonInvalid(false);
        }}
      />
      <p id="assignment-reason-hint" role={reasonInvalid ? 'alert' : undefined}
        className={`mb-0 mt-1.5 text-xs ${reasonInvalid ? 'text-red-600' : 'text-[var(--app-text-muted)]'}`}>
        {reasonInvalid ? 'Vui lòng nhập lý do từ 5 đến 500 ký tự.' : 'Nhập từ 5 đến 500 ký tự.'}
      </p>
    </div>
  );

  const footer = mode === 'conflict' ? (
    <div className="flex flex-wrap justify-end gap-2">
      <Button onClick={onClose} disabled={busy}>Đóng</Button>
      <Button type="primary" icon={<ReloadOutlined />} loading={busy} onClick={() => void reload()}>
        Tải lại hồ sơ
      </Button>
    </div>
  ) : mode === 'revoke' ? (
    <div className="flex flex-wrap justify-end gap-2">
      <Button onClick={() => changeMode('assignment')} disabled={busy}>Hủy</Button>
      <Button danger loading={busy} onClick={() => void submit('revoke')}>Xác nhận thu hồi</Button>
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {canRevoke && (
        <Button danger className="mr-auto" onClick={() => changeMode('revoke')} disabled={busy}>
          Thu hồi phân công
        </Button>
      )}
      <Button onClick={onClose} disabled={busy}>{canChoose || canRevoke ? 'Hủy' : 'Đóng'}</Button>
      {canChoose && (
        <Button type="primary" loading={busy} disabled={!selectedLecturer || searching || Boolean(candidateError)}
          onClick={() => void submit(assignee ? 'reassign' : 'assign')}>
          {assignee ? 'Lưu thay đổi' : 'Giao hồ sơ'}
        </Button>
      )}
    </div>
  );

  return (
    <Modal
      open
      centered
      title={mode === 'revoke' ? 'Thu hồi phân công?' : 'Phân công giảng viên'}
      width={700}
      keyboard={!busy}
      closable={!busy}
      maskClosable={!busy}
      onCancel={mode === 'revoke' ? () => changeMode('assignment') : onClose}
      styles={{ body: { maxHeight: 'calc(100dvh - 190px)', overflowY: 'auto' } }}
      className="lecturer-assignment-modal"
      footer={footer}
    >
      {actionError && <Alert className="mb-3" type="error" showIcon message={actionError} />}
      {mode === 'conflict' && (
        <Alert
          type="warning" showIcon message="Hồ sơ vừa thay đổi"
          description="Tải lại hồ sơ để kiểm tra bước hiện tại và danh sách giảng viên."
        />
      )}
      {mode === 'revoke' && (
        <>
          <p className="mb-1 font-medium">
            Thu hồi phân công của {assignee?.fullName} cho hồ sơ {assignment.submissionCode}?
          </p>
          <p className="m-0 text-[var(--app-text-muted)]">
            Bước kiểm tra quay về quy trình mặc định. Hạn xử lý giữ nguyên.
          </p>
          {reasonField(true)}
        </>
      )}
      {mode === 'assignment' && (
        <>
          <section aria-label="Thông tin hồ sơ" className="lecturer-assignment-summary rounded-lg border border-solid border-[var(--app-border)] px-4 py-3">
            <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
              <span className="font-semibold text-[var(--app-accent)]">{assignment.submissionCode}</span>
              <span className="font-semibold">{assignment.formName}</span>
              <div className="sm:ml-auto"><LecturerAssignmentStatus assigned={Boolean(assignee)} /></div>
            </div>
            <dl className="m-0 grid gap-x-6 gap-y-1.5 text-[13px] sm:grid-cols-2">
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-xs text-[var(--app-text-muted)]">Bước hiện tại</dt>
                <dd className="m-0 font-medium">{assignment.stepName}</dd>
              </div>
              <div className="flex flex-wrap gap-x-3">
                <dt className="text-xs text-[var(--app-text-muted)]">Hạn xử lý</dt>
                <dd className="m-0 font-medium">{assignment.deadlineAt ? formatDate(assignment.deadlineAt) : '—'}</dd>
              </div>
              {assignee && (
                <div className="flex flex-wrap gap-x-3 sm:col-span-2">
                  <dt className="text-xs text-[var(--app-text-muted)]">Giảng viên hiện tại</dt>
                  <dd className="m-0 font-medium">{assignee.fullName} · {assignee.maGV}</dd>
                </div>
              )}
            </dl>
          </section>

          {canChoose && (
            <section className="mt-4" aria-labelledby="select-assignment-lecturer">
              <h3 id="select-assignment-lecturer" className="mb-2 text-sm font-semibold">Chọn giảng viên</h3>
              <Input
                prefix={<SearchOutlined className="text-[var(--app-text-muted)]" />}
                placeholder="Tìm theo mã hoặc tên giảng viên"
                aria-label="Tìm theo mã hoặc tên giảng viên"
                value={search}
                allowClear
                disabled={busy}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setCandidatePage(1);
                }}
              />
              {selectedLecturer && !searching && !candidates?.data.some((person) => person.giangVienId === selectedLecturer.giangVienId) && (
                <div className="mt-2 text-xs text-[var(--app-text-muted)]">Đã chọn {selectedLecturer.fullName}</div>
              )}
              {searching ? (
                <div className="mt-3" role="status">
                  <div className="mb-2 flex items-center gap-2 text-xs text-[var(--app-text-muted)]">
                    <LoadingOutlined className="text-[var(--app-accent)]" /> Đang tìm giảng viên…
                  </div>
                  <Skeleton active title={false} paragraph={{ rows: 2, width: ['86%', '74%'] }} />
                </div>
              ) : candidateError ? (
                <Alert
                  className="mt-3" type="error" showIcon message="Không tải được danh sách"
                  description={candidateError}
                  action={<Button size="small" onClick={() => setCandidateRetry((value) => value + 1)}>Thử lại</Button>}
                />
              ) : candidates?.data.length ? (
                <>
                  <Radio.Group
                    aria-label="Giảng viên đủ điều kiện"
                    className="mt-2 flex w-full flex-col gap-2"
                    value={selectedLecturer?.giangVienId}
                    disabled={busy}
                    onChange={(event) => setSelectedLecturer(candidates.data.find((person) => person.giangVienId === event.target.value))}
                  >
                    {candidates.data.map((person) => (
                      <Radio key={person.giangVienId} value={person.giangVienId}
                        disabled={person.giangVienId === assignee?.giangVienId}
                        className="lecturer-assignment-candidate m-0 rounded-lg border border-[var(--app-border)] px-3 py-1.5"
                      >
                        <span className="block text-[13px] font-semibold">{person.fullName}</span>
                        <span className="block text-xs text-[var(--app-text-muted)]">
                          {[person.maGV, person.boMonName || person.email].filter(Boolean).join(' · ')}
                        </span>
                      </Radio>
                    ))}
                  </Radio.Group>
                  {candidates.meta.total > CANDIDATES_PER_PAGE && (
                    <Pagination className="mt-2 flex justify-end" size="small" current={candidatePage}
                      pageSize={CANDIDATES_PER_PAGE} total={candidates.meta.total} onChange={setCandidatePage}
                    />
                  )}
                </>
              ) : (
                <Empty
                  image={<InboxOutlined className="text-[28px] text-[var(--app-text-muted)]" />}
                  imageStyle={{ height: 30 }}
                  description={
                    <div>
                      <div className="font-semibold">Không tìm thấy giảng viên phù hợp</div>
                      <div className="mt-1 text-xs text-[var(--app-text-muted)]">Thử tên hoặc mã giảng viên khác.</div>
                    </div>
                  }
                />
              )}
              {assignee && reasonField(false)}
            </section>
          )}

          <section className="mt-4 border-0 border-t border-solid border-[var(--app-border)] pt-3" aria-labelledby="assignment-history">
            <h3 id="assignment-history" className="mb-2 flex items-center gap-2 text-sm font-semibold">
              <HistoryOutlined /> Lịch sử phân công
            </h3>
            {historyLoading ? <Skeleton active title={false} paragraph={{ rows: 2 }} /> :
              historyError ? (
                <Alert type="error" showIcon message="Không tải được lịch sử phân công."
                  action={<Button size="small" onClick={() => setHistoryRetry((value) => value + 1)}>Thử lại</Button>}
                />
              ) : history.length ? (
                <Timeline className="lecturer-assignment-timeline mt-3 text-[13px]" items={history.map((event, index) => ({
                  color: index === 0 ? 'blue' : 'gray',
                  children: <HistoryEntry event={event} />,
                }))} />
              ) : <p className="m-0 text-xs text-[var(--app-text-muted)]">Chưa có lịch sử phân công.</p>}
          </section>
        </>
      )}
    </Modal>
  );
}
