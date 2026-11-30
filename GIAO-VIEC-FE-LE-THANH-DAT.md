# Giao việc FE — Lê Thành Đạt

- **Dự án** — Hệ thống thủ tục hành chính điện tử.
- **Mục tiêu** — Xây dựng giao diện để quản trị viên phân công giảng viên và giảng viên xử lý hồ sơ được giao. Tận dụng bảng, hộp thoại xử lý và luồng đăng nhập của cổng quản trị.
- **Thời lượng dự kiến** — 13–17 ngày công trong 4 tuần, tính từ khi chốt nghiệp vụ với Đào Trung Tín (BE).
- **Tài liệu chung** — [Kế hoạch bảo trì và nâng cấp](KE-HOACH-BAO-TRI-NANG-CAP.md) · [Đầu việc và hợp đồng API của BE](GIAO-VIEC-BE-DAO-TRUNG-TIN.md).

## Tuần 1 — Chốt luồng giao diện và làm mock · 3–4 ngày

- [ ] Chốt với Tín phạm vi giao **bước kiểm tra hồ sơ** và vai trò được phép giao, xem, thu hồi hoặc xử lý. Thống nhất luồng quản trị viên giao việc, giảng viên xử lý và quản trị viên đổi người khi cần.
- [ ] Phác thảo hai màn hình **Phân công giảng viên** và **Việc được giao**. Chốt cột, bộ lọc, trạng thái trống, cách xem lịch sử và vị trí tùy chọn cho phép phân công trong cấu hình bước kiểm tra.
- [ ] Tạo kiểu dữ liệu TypeScript và dữ liệu mock từ mẫu JSON của Tín. Chốt tham số phân trang, bộ lọc, mã lỗi và trường thể hiện hành động được phép. Chuẩn bị sẵn dữ liệu cho giao, đổi, thu hồi và xung đột `409`.
- [ ] Chuẩn hóa hướng dẫn chạy local qua Vite. Trong PR bảo trì riêng, bổ sung ignore và đưa `node_modules` ra khỏi Git. Kiểm tra `npm ci` và khởi động FE từ checkout sạch.

**Bàn giao cho Tín** — Bố cục màn hình, danh sách trường FE cần và bản mock cho các luồng chính.

## Tuần 2 — Xây dựng giao diện trên mock · 4–5 ngày

- [ ] Thêm mục **Phân công giảng viên** trong khu vực Quy trình của quản trị viên. Bảng hiển thị mã hồ sơ, loại đơn, bước hiện tại, hạn xử lý và người nhận. Bổ sung lọc theo khoa, loại đơn và trạng thái phân công.
- [ ] Làm hộp thoại giao, đổi và thu hồi. Cho tìm giảng viên theo mã/tên, hiện người hiện tại trước khi đổi và yêu cầu lý do khi đổi hoặc thu hồi. Hiển thị trạng thái tải, thiếu kết quả và lỗi gửi. Khóa nút gửi trong lúc chờ phản hồi.
- [ ] Thêm tùy chọn **Cho phép phân công giảng viên** trong cấu hình bước kiểm tra. Đọc cấu hình cũ thiếu tùy chọn với mặc định tắt.
- [ ] Thêm **Việc được giao** cho giảng viên. Tái sử dụng bảng và hộp thoại kiểm tra hồ sơ. Định tuyến theo quyền, kể cả khi người dùng mở URL trực tiếp.

**Mốc bàn giao** — Hai màn hình chạy trên mock, có thể demo giao/đổi/thu hồi và xử lý hồ sơ.

## Tuần 3 — Kết nối API và kiểm thử giao diện · 3–4 ngày

- [ ] Kết nối danh sách của quản trị viên, danh sách cá nhân, tìm ứng viên, lưu phân công và lịch sử bằng Axios hiện có. Dùng phân trang phía server theo hợp đồng. Hiển thị hành động dựa trên dữ liệu quyền BE trả về.
- [ ] Xử lý `409` bằng thông báo hồ sơ vừa thay đổi và tải dữ liệu mới trước khi người dùng thử lại. Hiển thị lỗi quyền/lỗi mạng phù hợp. Kiểm tra khi người nhận cũ mở lại hồ sơ sau khi đổi người.
- [ ] Hoàn thiện phần lịch sử với hành động, người thực hiện, người nhận cũ/mới, thời điểm và lý do. Kiểm tra chọn giảng viên bằng bàn phím, đọc lỗi của form và hiển thị trên màn hình nhỏ.
- [ ] Cùng Tín chạy luồng giao → đổi → giảng viên mới kiểm tra → xem lịch sử. Thử thêm hồ sơ chưa phân công và hồ sơ thay đổi bước trong lúc hộp thoại đang mở.

## Tuần 4 — Nghiệm thu và bàn giao · 3–4 ngày

- [ ] Cấu hình CI chạy `npm run lint` và `npm run build` theo thay đổi FE. Chạy lại các luồng đăng nhập, biểu mẫu, hồ sơ chờ ký và dashboard.
- [ ] Cùng Tín kiểm tra trên staging trước và sau khi bật chức năng. Ghi phiên bản FE tương thích với API. Xác minh menu và thao tác hiển thị phù hợp theo tài khoản và trạng thái bật/tắt.
- [ ] Bàn giao PR FE, hướng dẫn ngắn cho quản trị viên và giảng viên, cùng checklist hoặc video demo. Sau phát hành, rà lỗi đăng nhập, lỗi tải dữ liệu và phản hồi giao diện hằng tuần.

## Tiêu chí bàn giao

- [ ] Quản trị viên giao, đổi và thu hồi được hồ sơ trên giao diện. Sau khi tải lại, người nhận, lịch sử và hạn xử lý khớp dữ liệu BE.
- [ ] Giảng viên nhìn thấy việc được giao và xử lý được bước kiểm tra. Tài khoản ngoài quyền không mở được màn hình bị giới hạn qua menu hoặc URL trực tiếp.
- [ ] Màn hình hiển thị rõ khi đang tải, không có dữ liệu, lỗi mạng, lỗi quyền và xung đột `409`. Người dùng có thể tải lại dữ liệu và tiếp tục thao tác.
- [ ] CI lint/build đạt. Hai người chạy được kịch bản nghiệm thu chung trên staging và có hướng dẫn cho người dùng.

**Sau bản đầu** — Ưu tiên bộ lọc *Sắp đến hạn* và *Quá hạn* trong **Việc được giao**, sau đó bổ sung giao diện báo cáo khối lượng. Xếp riêng phần chọn nhiều hồ sơ để giao và thay đổi phân trang danh sách hồ sơ chờ.
