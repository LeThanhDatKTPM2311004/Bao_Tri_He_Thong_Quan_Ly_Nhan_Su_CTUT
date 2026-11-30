# Giao việc BE — Đào Trung Tín

- **Dự án** — Hệ thống thủ tục hành chính điện tử.
- **Mục tiêu** — Cung cấp API cho quản trị viên giao, đổi và thu hồi việc kiểm tra hồ sơ của giảng viên. Bảo đảm dữ liệu, quyền xử lý và lịch sử khớp với trạng thái quy trình.
- **Thời lượng dự kiến** — 14–18 ngày công trong 4 tuần, tính từ khi chốt nghiệp vụ với Lê Thành Đạt (FE).
- **Tài liệu chung** — [Kế hoạch bảo trì và nâng cấp](KE-HOACH-BAO-TRI-NANG-CAP.md) · [Đầu việc FE](GIAO-VIEC-FE-LE-THANH-DAT.md).

## Tuần 1 — Chốt nghiệp vụ, API và môi trường · 3–4 ngày

- [ ] Cùng Đạt xác nhận phạm vi là giao **bước kiểm tra hồ sơ**. Chốt ai được giao việc, điều kiện chọn giảng viên cùng phạm vi khoa/bộ môn, quyền quản trị viên xử lý thay và cách hoạt động khi thu hồi. Đề xuất bản đầu giới hạn quyền giao cho quản trị viên và quyền xử lý bước đã giao cho giảng viên được chọn.
- [ ] Chốt hợp đồng API trước cuối tuần. Gửi Đạt mẫu JSON cho danh sách có dữ liệu, danh sách trống, giao thành công, lỗi quyền và xung đột `409`. Thống nhất dữ liệu cấu hình bước, phân trang, bộ lọc và danh sách hành động được phép.
- [ ] Viết hướng dẫn chạy Node.js, MongoDB local, seed và kiểm thử từ checkout sạch. Dùng DB test riêng và thêm kiểm tra môi trường trước thao tác dọn dữ liệu của bộ test. Chuẩn bị dữ liệu demo gồm một quản trị viên, hai giảng viên đủ điều kiện, một tài khoản ngoài phạm vi và một hồ sơ cũ.

**Bàn giao cho Đạt** — Hợp đồng API, mẫu JSON để làm mock, cách chạy backend và kịch bản demo dùng chung.

### Hợp đồng API đề xuất

Các đường dẫn dùng chung tiền tố `/api/v1/workflows`. Giữ định dạng phản hồi hiện có của BE.

- `GET /assignments` — danh sách cho quản trị viên, lọc theo khoa, loại đơn, tình trạng phân công và phân trang.
- `GET /assignments/mine` — việc đang được giao cho tài khoản đăng nhập, kèm các hành động được phép.
- `GET /:fileId/assignment/candidates` — tìm và phân trang giảng viên đủ điều kiện theo mã hoặc tên.
- `PUT /:fileId/assignment` — nhận `giangVienId` hoặc `null` khi thu hồi, `stepOccurrenceId`, `version`, và `reason` khi đổi người hoặc thu hồi.
- `GET /:fileId/assignment/history` — trả hành động, người thực hiện, người nhận cũ/mới, thời điểm và lý do trong phạm vi được phép xem.

## Tuần 2 — Xây dựng API phân công · 4–5 ngày

- [ ] Bổ sung tùy chọn cho phép phân công ở bước kiểm tra không có thao tác ký. Mặc định tắt với cấu hình cũ. Tái sử dụng danh mục giảng viên và quan hệ tài khoản hiện có.
- [ ] Thêm phân công hiện tại và lịch sử theo từng lần hồ sơ vào bước trong `WorkflowInstance`. Mỗi lần vào bước chỉ có một người nhận đang hiệu lực. Ghi trạng thái và sự kiện cùng một cập nhật. Hồ sơ cũ thiếu trường mới được xử lý như hồ sơ chưa phân công.
- [ ] Triển khai API danh sách, tìm giảng viên và giao/đổi/thu hồi. Kiểm tra trạng thái tài khoản và phạm vi tại thời điểm ghi. Đổi người hoặc thu hồi cần lý do, giữ hạn xử lý. Gửi lại cùng một thao tác hợp lệ không sinh thêm sự kiện trùng.
- [ ] Kiểm tra phiên bản và lần vào bước khi ghi phân công hoặc xử lý hồ sơ. Trả `409` khi dữ liệu đã đổi hoặc hồ sơ đã chuyển bước. Đồng bộ ngay với Đạt nếu hợp đồng API cần điều chỉnh.

**Bàn giao cho Đạt** — API chạy trên dữ liệu demo và danh sách các luồng đã sẵn sàng để thay mock.

## Tuần 3 — Tích hợp quyền, lịch sử và kiểm thử · 4–5 ngày

- [ ] Áp dụng kiểm tra quyền cho danh sách, chi tiết, truy cập tệp, lịch sử và các thao tác xử lý, kể cả hàng loạt. Hủy hiệu lực quyền phát sinh từ phân công cũ khi đổi người, thu hồi hoặc chuyển bước. Giữ quyền xem hợp lệ từ vai trò khác theo quy tắc hiện hành.
- [ ] Xử lý trường hợp người được giao bị khóa hoặc chuyển đơn vị. Chặn quyền xử lý và cho phép quản trị viên chọn người khác hoặc thu hồi. Khi hồ sơ quay lại cùng bước, dùng lần vào bước mới và giữ bản ghi cũ trong lịch sử.
- [ ] Kiểm thử workflow và auth trên DB test riêng. Bao phủ hồ sơ cũ, phân công sai quyền, cập nhật đồng thời, chuyển bước trong lúc đổi người, truy cập tệp và xử lý hàng loạt. Cùng Đạt chạy luồng giao → đổi → giảng viên mới kiểm tra → xem lịch sử.

## Tuần 4 — Nghiệm thu và bàn giao · 3–4 ngày

- [ ] Thiết lập CI chạy kiểm thử khi BE thay đổi. Xác minh dữ liệu và chỉ mục trên staging, chạy lại các luồng cố vấn lớp và ký duyệt hiện có.
- [ ] Cùng Đạt kiểm thử trên staging với tính năng tắt trước, rồi bật cho nhóm dùng thử. Diễn tập sao lưu và phục hồi trên DB riêng. Ghi cách dừng giao việc mới và xử lý các phân công còn hiệu lực khi quay lui.
- [ ] Bàn giao PR BE, phiên bản hợp đồng API cuối, hướng dẫn chạy/seed/test, dữ liệu demo và kết quả kiểm thử. Sau phát hành, theo dõi lỗi API, kết nối DB và bộ quét quá hạn hằng tuần.

## Tiêu chí bàn giao

- [ ] Quản trị viên có thể giao, đổi và thu hồi hồ sơ hợp lệ. Lịch sử lưu đủ người thực hiện, người nhận, thời điểm và lý do khi cần.
- [ ] Giảng viên phù hợp chỉ có quyền xử lý theo bước được giao. Kiểm thử chứng minh tài khoản ngoài phạm vi bị chặn cả khi gọi API trực tiếp.
- [ ] Thao tác đồng thời hoặc lỗi thời được xử lý nhất quán. Hồ sơ cũ, hạn xử lý và luồng cố vấn/ký duyệt đã qua kiểm tra hồi quy.
- [ ] Đạt dùng được API trên staging và có tài liệu để cấu hình, kiểm thử, bật hoặc dừng chức năng.

**Sau bản đầu** — Ưu tiên mở rộng bộ quét để nhắc việc trước hạn và bổ sung API báo cáo khối lượng công việc. Xếp riêng các đầu việc phân công hàng loạt và tối ưu truy vấn danh sách hồ sơ chờ.
