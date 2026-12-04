import { useCallback, useEffect, useState } from 'react';
import { Alert, Breadcrumb, Button, Card, Empty, Select, message } from 'antd';
import type { TableProps } from 'antd';
import { HomeOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/shared/components/ui/PageHeader';
import { ResponsiveTable } from '@/shared/components/ui/ResponsiveTable';
import { usePagination } from '@/shared/hooks/usePagination';
import type { PaginatedResponse } from '@/shared/types/api.types';
import { formatDate } from '@/shared/utils/formatDate';
import { getApiErrorMessage } from '@/shared/utils/getApiErrorMessage';
import { useLiveRefresh } from '@/shared/hooks/useLiveRefresh';
import { LecturerAssignmentModal } from '../components/LecturerAssignmentModal';
import { LecturerAssignmentStatus } from '../components/LecturerAssignmentStatus';
import { isAssignmentsDemo, lecturerAssignmentsApi } from '../services/lecturerAssignmentsApi';
import type { AssignmentAction, AssignmentFilterOptions, AssignmentFilters,
  AssignmentStatus, LecturerAssignment } from '../types/lecturerAssignments.types';
import './lecturerAssignments.css';

const emptyOptions: AssignmentFilterOptions = { khoas: [], forms: [] };
const statusOptions: { value: AssignmentStatus; label: string }[] = [
  { value: 'assigned', label: 'Đã phân công' },
  { value: 'unassigned', label: 'Chưa phân công' },
];
const successMessages: Record<AssignmentAction, string> = {
  assign: 'Đã phân công hồ sơ.',
  reassign: 'Đã đổi giảng viên phụ trách.',
  revoke: 'Đã thu hồi phân công.',
};

export function LecturerAssignmentsPage() {
  const [filters, setFilters] = useState<AssignmentFilters>({});
  const { page, limit, setPage, onPageChange } = usePagination();
  const [list, setList] = useState<PaginatedResponse<LecturerAssignment>>();
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [listRetry, setListRetry] = useState(0);
  const [options, setOptions] = useState(emptyOptions);
  const [optionsError, setOptionsError] = useState('');
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [selected, setSelected] = useState<LecturerAssignment | null>(null);

  const fetchList = useCallback((signal?: AbortSignal) =>
    lecturerAssignmentsApi.list({ ...filters, page, limit }, signal),
  [filters, page, limit]);

  useEffect(() => {
    const request = new AbortController();
    setLoading(true);
    setListError('');
    void fetchList(request.signal).then((response) => {
      if (request.signal.aborted) return;
      const lastPage = Math.max(1, response.meta.totalPages);
      if (page > lastPage) setPage(lastPage);
      else setList(response);
    }).catch((error: unknown) => {
      if (request.signal.aborted) return;
      setList(undefined);
      setListError(getApiErrorMessage(error, 'Không thể tải danh sách phân công.'));
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [fetchList, listRetry, page, setPage]);

  useEffect(() => {
    let active = true;
    setOptionsLoading(true);
    setOptionsError('');
    void lecturerAssignmentsApi.filterOptions().then((result) => {
      if (active) setOptions(result);
    }).catch(() => {
      if (active) setOptionsError('Không tải được danh sách khoa và loại đơn.');
    }).finally(() => {
      if (active) setOptionsLoading(false);
    });
    return () => { active = false; };
  }, [optionsRetry]);

  const updateFilters = (next: AssignmentFilters) => {
    setFilters(next);
    setPage(1);
  };

  const retry = () => setListRetry((value) => value + 1);
  useLiveRefresh(() => { if (!selected) retry(); });

  const reloadSelected = async (fileId: string) => {
    const response = await fetchList();
    setList(response);
    setListError('');
    const lastPage = Math.max(1, response.meta.totalPages);
    if (page > lastPage) setPage(lastPage);
    const current = response.data.find((item) => item.fileId === fileId);
    setSelected(current ?? null);
    if (!current) void message.info('Hồ sơ đã rời danh sách hiện tại.');
  };

  const columns: TableProps<LecturerAssignment>['columns'] = [
    {
      title: 'Mã hồ sơ',
      dataIndex: 'submissionCode',
      width: 116,
      render: (code: string, row) => (
        <Button type="link" size="small" className="h-auto p-0 text-[13px] font-semibold" onClick={() => setSelected(row)}>
          {code}
        </Button>
      ),
    },
    { title: 'Loại đơn', dataIndex: 'formName', width: 218 },
    { title: 'Bước hiện tại', dataIndex: 'stepName', width: 178 },
    {
      title: 'Hạn xử lý',
      dataIndex: 'deadlineAt',
      width: 132,
      render: (date: string | null) => date ? formatDate(date) : '—',
    },
    { title: 'Giảng viên', width: 174, render: (_, row) => row.assignee?.fullName ?? '—' },
    {
      title: 'Tình trạng',
      width: 149,
      render: (_, row) => <LecturerAssignmentStatus assigned={Boolean(row.assignee)} />,
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 130,
      render: (_, row) => {
        const canAssign = !row.assignee && row.allowedActions.includes('assign');
        return (
          <Button
            type={canAssign ? 'primary' : 'default'} size="small"
            className="min-h-[30px] w-[100px] text-xs" onClick={() => setSelected(row)}
            aria-label={`${canAssign ? 'Phân công' : 'Chi tiết'} ${row.submissionCode}`}
          >
            {canAssign ? 'Phân công' : 'Chi tiết'}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="min-w-0">
      <Breadcrumb className="mb-4 text-[13px]" items={[
        { title: <Link to="/workflows/pending"><HomeOutlined className="mr-2" />Quy trình</Link> },
        { title: 'Phân công giảng viên' },
      ]} />
      <PageHeader title="Phân công giảng viên" subtitle="Giao bước kiểm tra hồ sơ cho giảng viên theo phạm vi phụ trách." />
      {isAssignmentsDemo && (
        <div className="mb-3 text-xs text-[var(--app-text-muted)]">Dữ liệu demo · Phân công được lưu trong trình duyệt này.</div>
      )}
      <Card className="rounded-xl border border-[var(--app-border)] shadow-none" styles={{ body: { padding: 'clamp(12px, 2vw, 24px)' } }}>
        <div className="lecturer-assignment-filters mb-4 flex flex-wrap gap-3">
          <Select aria-label="Lọc theo khoa" className="assignment-filter-select" placeholder="Tất cả khoa"
            value={filters.khoaId} options={options.khoas} loading={optionsLoading} allowClear
            onChange={(khoaId) => updateFilters({ ...filters, khoaId })}
          />
          <Select aria-label="Lọc theo loại đơn" className="assignment-filter-select" placeholder="Tất cả loại đơn"
            value={filters.formId} options={options.forms} loading={optionsLoading} allowClear
            onChange={(formId) => updateFilters({ ...filters, formId })}
          />
          <Select aria-label="Lọc theo tình trạng" className="assignment-filter-select" placeholder="Tất cả tình trạng"
            value={filters.status} options={statusOptions} allowClear
            onChange={(status) => updateFilters({ ...filters, status })}
          />
          <Button onClick={() => updateFilters({})}>Đặt lại</Button>
        </div>
        {optionsError && (
          <Alert className="mb-3" type="warning" showIcon message={optionsError}
            action={<Button size="small" onClick={() => setOptionsRetry((value) => value + 1)}>Thử lại</Button>}
          />
        )}
        {listError ? (
          <Alert type="error" showIcon message="Không tải được danh sách phân công" description={listError}
            action={<Button size="small" onClick={retry}>Thử lại</Button>}
          />
        ) : (
          <ResponsiveTable<LecturerAssignment>
            rowKey="fileId" columns={columns} dataSource={list?.data ?? []} loading={loading}
            size="small" className="lecturer-assignment-table" scroll={{ x: 920 }} topScrollbar={false}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có hồ sơ phù hợp" /> }}
            pagination={{
              current: page, pageSize: limit, total: list?.meta.total ?? 0,
              onChange: onPageChange, pageSizeOptions: [10, 20, 50],
              showTotal: (total, range) => total
                ? `Hiển thị ${range[0]}–${range[1]} trong ${total} hồ sơ`
                : '0 hồ sơ',
            }}
          />
        )}
      </Card>
      {selected && (
        <LecturerAssignmentModal
          key={`${selected.fileId}:${selected.stepOccurrenceId}:${selected.version}`}
          assignment={selected}
          onClose={() => setSelected(null)}
          onReload={reloadSelected}
          onSaved={(action) => {
            setSelected(null);
            void message.success(successMessages[action]);
            retry();
          }}
        />
      )}
    </div>
  );
}
