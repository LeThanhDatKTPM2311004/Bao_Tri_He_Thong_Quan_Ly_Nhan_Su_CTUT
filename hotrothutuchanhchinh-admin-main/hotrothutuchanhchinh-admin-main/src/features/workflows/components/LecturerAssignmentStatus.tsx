import { Tag } from 'antd';

export function LecturerAssignmentStatus({ assigned }: { assigned: boolean }) {
  return (
    <Tag
      color={assigned ? 'green' : 'default'}
      className="lecturer-assignment-status m-0 whitespace-nowrap rounded-md px-2 text-[11px] font-medium"
    >
      {assigned ? 'Đã phân công' : 'Chưa phân công'}
    </Tag>
  );
}
