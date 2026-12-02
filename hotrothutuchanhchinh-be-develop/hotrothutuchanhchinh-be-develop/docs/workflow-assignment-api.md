# API phân công giảng viên

Các API dùng tiền tố `/api/v1/workflows` và phản hồi bọc theo định dạng hiện hành `{ success, data, message }`. Danh sách có phân trang server với `page` và `limit` (tối đa 100).

## Điều kiện phân công

- Chỉ quản trị viên được xem danh sách quản lý, tìm ứng viên, giao/đổi/thu hồi và xem lịch sử phân công.
- Bước phải được cấu hình `allowAssignment: true`, `action: "review"`, `allowSign: false`, `requiresSignature: false`. Cấu hình cũ mặc định không bật.
- Ứng viên là giảng viên đang hoạt động, có tài khoản `lecturer` hoặc `academic_advisor` hoạt động liên kết hai chiều với hồ sơ giảng viên, cùng khoa với hồ sơ. Bước trưởng/phó bộ môn còn yêu cầu cùng bộ môn.
- Mỗi lần hồ sơ vào bước có `stepOccurrenceId` riêng. Cập nhật dùng thêm `version`; dữ liệu cũ thiếu occurrence được hỗ trợ bằng mã tương thích cho đến lần cập nhật đầu.
- Người được giao là người duy nhất được xử lý bước đó. Đổi người hoặc thu hồi cần lý do 5–500 ký tự. Thu hồi xóa người nhận hiện tại để hồ sơ theo lại quy tắc vai trò cũ.

## Danh sách cho quản trị viên

`GET /assignments?page=1&limit=20&khoaId=<id>&formId=<id>&assignmentStatus=assigned`

`assignmentStatus` nhận `assigned` hoặc `unassigned`; có thể lọc thêm `status` (`pending`, `in_progress`, `overdue`). Phản hồi:

```json
{
  "success": true,
  "data": {
    "data": [{
      "fileId": "<fileId>",
      "submissionCode": "A1B2C3",
      "formName": "Xác nhận sinh viên",
      "currentStepOrder": 1,
      "currentStepName": "Cố vấn học tập",
      "assignment": {
        "stepOccurrenceId": "<occurrenceId>",
        "version": 0,
        "current": null
      },
      "assignee": null
    }],
    "meta": { "page": 1, "limit": 20, "total": 1, "totalPages": 1 }
  },
  "message": "Success"
}
```

## Việc của giảng viên đăng nhập

`GET /assignments/mine?page=1&limit=20`

Chỉ trả việc đang giao cho tài khoản hiện tại và còn đủ điều kiện. Mỗi hàng có `allowedActions` (`approve`, và tùy cấu hình `reject`/`return`). Các nút xử lý tiếp tục dùng API workflow hiện có (`/:fileId/approve`, `/:fileId/reject`, `/:fileId/return`); BE kiểm tra phân công tại thời điểm thao tác. `/pending` cũng trả các việc được giao cho giảng viên để tương thích danh sách chờ hiện tại.

## Ứng viên đủ điều kiện

`GET /:fileId/assignment/candidates?search=<mã hoặc tên>&page=1&limit=20`

Trả `data`, `meta` và `step` gồm occurrence/version cần gửi khi cập nhật.

## Giao, đổi hoặc thu hồi

`PUT /:fileId/assignment`

Giao hoặc đổi:

```json
{
  "giangVienId": "<giangVienId>",
  "stepOccurrenceId": "<occurrenceId>",
  "version": 0,
  "reason": "Điều chỉnh phân công theo lịch trực"
}
```

`reason` có thể bỏ khi giao lần đầu. Gửi cùng người nhận hiện tại là idempotent và không thêm sự kiện. Thu hồi gửi `giangVienId: null` và lý do. Phiên bản hoặc occurrence cũ trả HTTP `409`, mã lỗi `CONFLICT`.

## Lịch sử phân công

`GET /:fileId/assignment/history`

Chỉ quản trị viên. Mỗi sự kiện có `action` (`assigned`, `reassigned`, `revoked`), người thao tác, người nhận cũ/mới, thời điểm và lý do.
