# Kế hoạch bảo trì và nâng cấp hệ thống thủ tục hành chính

- **Nhân sự** — 1 người phụ trách backend (BE) và 1 người phụ trách frontend (FE).
- **Thời lượng đề xuất** — 4 tuần, tính từ lúc chốt nghiệp vụ. Ước tính BE 14–18 ngày công và FE 13–17 ngày công.

## 1. Mục tiêu và giả định nghiệp vụ

Ưu tiên phát hành chức năng **Phân công giảng viên xử lý hồ sơ**, đồng thời chuẩn hóa cách chạy dự án và bổ sung kiểm tra để hai người có thể phát hành độc lập. Sau bản đầu, ưu tiên các cải tiến giúp quản trị viên theo dõi và xử lý công việc nhanh hơn.

Kế hoạch giả định **phân công giảng viên** là giao một bước kiểm tra của hồ sơ cho một giảng viên có tài khoản trong hệ thống. Trước khi triển khai, hai người cần xác nhận đối tượng được phân công, phạm vi đơn vị và người có quyền giao việc. Nếu nghiệp vụ thực tế là **phân công giảng dạy theo học kỳ**, cần chốt lại mô hình theo học phần, lớp học phần, học kỳ và số tiết rồi ước tính riêng.

## 2. Phần có thể tái sử dụng

- **Danh mục giảng viên, lớp và quyền.** Hệ thống đã có hồ sơ giảng viên, quan hệ khoa/bộ môn, gán cố vấn theo `Lop.coVanId` và gán quyền qua `GiangVienQuyen`. Tái sử dụng danh mục và tài khoản liên kết để chọn người nhận việc. [API tổ chức](hotrothutuchanhchinh-be-develop/hotrothutuchanhchinh-be-develop/src/modules/organization/organization.routes.js) · [Trang quản lý giảng viên](hotrothutuchanhchinh-admin-main/hotrothutuchanhchinh-admin-main/src/features/organization/pages/GiangVienPage.tsx)
- **Quy trình xử lý hồ sơ.** `WorkflowInstance` có bước hiện tại, trạng thái và lịch sử xử lý. Quyền hiện được tính theo vai trò, đơn vị và cố vấn của lớp. Tái sử dụng quy tắc này để kiểm tra phạm vi hồ sơ và giới hạn quyền người được giao theo từng bước. [Mô hình quy trình](hotrothutuchanhchinh-be-develop/hotrothutuchanhchinh-be-develop/src/modules/workflows/workflow.model.js) · [Quy tắc phạm vi](hotrothutuchanhchinh-be-develop/hotrothutuchanhchinh-be-develop/src/modules/workflows/workflowScope.js)
- **Màn hình và dịch vụ dùng chung.** Dùng lại bảng hồ sơ chờ, hộp thoại xử lý, Axios và thành phần thông báo. Khu quản trị hiện gọi API qua Vite khi chạy local. Bản demo đã xác minh đăng nhập, tải biểu mẫu và dashboard có dữ liệu, nên có thể dùng các luồng này làm mốc kiểm tra hồi quy. [Trang hồ sơ chờ](hotrothutuchanhchinh-admin-main/hotrothutuchanhchinh-admin-main/src/features/workflows/pages/PendingApprovalsPage.tsx) · [Cấu hình Vite](hotrothutuchanhchinh-admin-main/hotrothutuchanhchinh-admin-main/vite.config.ts)

## 3. Bản đầu của chức năng phân công

### Luồng sử dụng

1. Quản trị viên mở danh sách **Phân công giảng viên**, lọc hồ sơ đang chờ theo khoa, biểu mẫu hoặc trạng thái phân công.
2. Quản trị viên chọn một hồ sơ, tìm người nhận theo mã hoặc tên giảng viên. BE chỉ trả giảng viên đang hoạt động, có tài khoản liên kết và thỏa phạm vi khoa/bộ môn áp dụng cho bước. Hiển thị trạng thái trống khi chưa có người phù hợp.
3. Quản trị viên giao hoặc đổi người thực hiện, hoặc thu hồi phân công. Đổi người và thu hồi yêu cầu lý do. Mỗi lần vào một bước chỉ có tối đa một người đang được giao. Giữ nguyên hạn xử lý khi đổi người.
4. Giảng viên thấy hồ sơ trong **Việc được giao** và xử lý theo các hành động được phép của bước kiểm tra. Người được thay thế mất quyền xử lý từ lần tải hoặc thao tác kế tiếp. Quản trị viên xem lịch sử giao, đổi và thu hồi.

**Quy tắc áp dụng.** Chỉ bật cho bước kiểm tra được đánh dấu cho phép phân công và không có thao tác ký. Hồ sơ chưa được giao tiếp tục theo quy tắc hiện hành. Sau khi bước kết thúc, hồ sơ bị trả lại hoặc quay vào bước lần nữa, phân công cũ nằm trong lịch sử và lần xử lý mới áp dụng lại quy tắc hiện hành cho đến khi có phân công mới. Tài khoản giảng viên chỉ được xem dữ liệu và thực hiện hành động trong phạm vi hồ sơ được giao. Quyết định quản trị viên có được xử lý thay sẽ chốt trước khi BE triển khai. Đề xuất quyền xử lý thuộc người được giao, quản trị viên có thể đổi người hoặc thu hồi để khôi phục luồng cũ.

### Backend phụ trách

- Xác nhận danh sách vai trò và ma trận quyền **xem hồ sơ, giao việc, xử lý, thu hồi**. Tách quyền giao việc khỏi quyền ký. Dùng cùng quy tắc kiểm tra ở danh sách, chi tiết, tệp đính kèm và các API xử lý, kể cả xử lý hàng loạt.
- Bổ sung người nhận, thời điểm, phiên bản phân công và lịch sử theo từng lần hồ sơ vào bước. Đề xuất lưu trạng thái và sự kiện phân công trong cùng `WorkflowInstance` để cập nhật nguyên tử trên MongoDB cục bộ. Các hồ sơ cũ thiếu trường mới được đọc như hồ sơ chưa phân công.
- Dùng điều kiện cập nhật theo lần vào bước và phiên bản hiện hành ở cả thao tác phân công và xử lý. Khi hai quản trị viên cùng thao tác hoặc hồ sơ vừa chuyển bước, từ chối thao tác trên dữ liệu cũ bằng `409`. Yêu cầu lặp lại cho cùng người nhận không sinh thêm sự kiện.
- Viết kiểm thử cho quyền sai phạm vi, giảng viên bị khóa, xung đột cập nhật, đổi/thu hồi, hồ sơ cũ và hồ sơ quay lại bước cũ. Nếu giảng viên bị khóa hoặc chuyển đơn vị giữa chừng, chặn xử lý và cho quản trị viên đổi người hoặc thu hồi.

### Frontend phụ trách

- Thêm mục **Phân công giảng viên** cho quản trị viên trong khu vực Quy trình. Dùng bảng hồ sơ hiện có và thêm lọc, người đang được giao, hộp thoại tìm giảng viên, nhập lý do và lịch sử.
- Thêm tùy chọn **Cho phép phân công giảng viên** trong cấu hình bước kiểm tra. Xử lý trường hợp quy trình cũ thiếu tùy chọn bằng mặc định tắt.
- Thêm **Việc được giao** cho giảng viên bằng cách tái sử dụng danh sách và hộp thoại kiểm tra hồ sơ. Dựa vào quyền và hành động BE trả về để hiển thị nút phù hợp. Bổ sung kiểm tra khi người dùng mở URL trực tiếp.
- Tạo dữ liệu mock từ hợp đồng API ngay tuần đầu. Xử lý trạng thái tải, danh sách trống, lỗi quyền, lỗi mạng và làm mới khi nhận `409`. Khóa gửi lặp trong lúc chờ phản hồi và kiểm tra thao tác bằng bàn phím trên form chọn giảng viên.

### Hợp đồng API cần chốt trong tuần 1

Các đường dẫn dưới đây dùng chung tiền tố `/api/v1/workflows`. Giữ cấu trúc phản hồi `success`, `data`, `message` hoặc `error.code` theo BE hiện có.

- `GET /assignments` — danh sách hồ sơ cho quản trị viên, có phân trang và lọc theo khoa, loại đơn, tình trạng được giao.
- `GET /assignments/mine` — danh sách việc đang được giao cho tài khoản đăng nhập.
- `GET /:fileId/assignment/candidates` — tìm và phân trang danh sách giảng viên đủ điều kiện cho bước hiện tại.
- `PUT /:fileId/assignment` — giao, đổi hoặc thu hồi. Gửi `giangVienId` hoặc `null` khi thu hồi, kèm `stepOccurrenceId`, `version` và `reason` khi đổi hoặc thu hồi.
- `GET /:fileId/assignment/history` — nhật ký gồm hành động, người thực hiện, người nhận cũ/mới, thời điểm và lý do. Chỉ trả cho người có quyền xem lịch sử phân công.
- BE cung cấp mẫu thành công, danh sách trống, lỗi dữ liệu, lỗi quyền và xung đột. Response danh sách có mã hồ sơ, tên bước, hạn xử lý, người nhận hiện tại và các thao tác được phép. Hai bên thống nhất tên trường, phân trang và mã lỗi trước khi kết nối.

### Tiêu chí nghiệm thu

- [ ] Quản trị viên giao được một hồ sơ cho giảng viên đúng phạm vi. Giảng viên thấy hồ sơ trong **Việc được giao** và xử lý thành công bước kiểm tra.
- [ ] Giảng viên ngoài phạm vi và tài khoản không có quyền bị chặn khi gọi trực tiếp API hồ sơ, tệp hoặc xử lý hàng loạt. Sau khi đổi người, quyền truy cập phát sinh từ phân công cũ hết hiệu lực và các quyền xem độc lập vẫn tuân theo quy tắc hiện hành.
- [ ] Đổi người và thu hồi hiển thị đúng sau khi tải lại, lưu lý do và giữ hạn xử lý. Thu hồi đưa bước trở lại luồng xử lý mặc định.
- [ ] Hai thao tác giao/đổi đồng thời chỉ áp dụng một thay đổi theo phiên bản hợp lệ. Khi hồ sơ đã chuyển bước, thao tác trên dữ liệu cũ trả `409` và FE tải lại hồ sơ.
- [ ] Hồ sơ cũ chưa phân công vẫn xử lý được. Hồ sơ quay lại bước cũ không tự khôi phục phân công trước đó. Các luồng cố vấn lớp và ký duyệt hiện có vượt qua kiểm tra hồi quy.

## 4. Lộ trình cho hai người

### Tuần 1 — Chốt nghiệp vụ và chuẩn hóa môi trường

- **BE · 3–4 ngày.** Chốt quy tắc phạm vi và hợp đồng API với FE. Viết hướng dẫn chạy BE, MongoDB local, seed demo và kiểm thử. Bổ sung bước kiểm tra rõ ràng môi trường test vì tiện ích kiểm thử hiện gọi `dropDatabase()` khi dọn dữ liệu.
- **FE · 3–4 ngày.** Lên bố cục màn hình và mock các trạng thái API. Chuẩn hóa cấu hình local qua Vite. Đưa `node_modules` của FE ra khỏi Git trong PR riêng, bổ sung ignore và xác minh cài lại bằng lockfile trên checkout sạch.
- **Mốc bàn giao.** Tài liệu API, dữ liệu mock và một kịch bản demo dùng chung. Cả hai chạy được dự án từ checkout sạch.

### Tuần 2 — Làm chức năng song song

- **BE · 4–5 ngày.** Thêm mô hình phân công, API danh sách, tìm giảng viên và cập nhật phân công. Kiểm tra quyền và xung đột khi ghi.
- **FE · 4–5 ngày.** Dựng danh sách, hộp thoại giao/đổi/thu hồi và trang việc được giao bằng mock. Thống nhất cách hiện lỗi và dữ liệu trống với BE.
- **Mốc bàn giao.** API chạy trên dữ liệu demo, FE hoàn tất các luồng chính trên mock và bắt đầu thay mock bằng API thật.

### Tuần 3 — Tích hợp và kiểm thử nghiệp vụ

- **BE · 4–5 ngày.** Áp dụng kiểm tra quyền vào luồng xử lý, tệp và lịch sử. Kiểm tra đổi/thu hồi, bước chuyển trạng thái và tương thích hồ sơ cũ. Chạy bộ kiểm thử workflow và auth trên DB test riêng.
- **FE · 3–4 ngày.** Kết nối API thật, thêm lịch sử, xử lý `409` và kiểm tra điều hướng theo quyền. Kiểm tra trên trình duyệt ở kích thước máy tính và màn hình nhỏ.
- **Mốc bàn giao.** Hai người cùng chạy kịch bản quản trị viên giao việc, giảng viên xử lý, rồi quản trị viên đổi hoặc thu hồi trên một hồ sơ khác.

### Tuần 4 — Nghiệm thu, phát hành và bàn giao

- **BE · 3–4 ngày.** Kiểm tra dữ liệu và chỉ mục trên staging. Cấu hình CI chạy test theo thay đổi BE. Diễn tập sao lưu, khôi phục dữ liệu demo và tắt giao việc mới khi cần quay lui.
- **FE · 3–4 ngày.** Sửa lỗi nghiệm thu, cấu hình CI chạy `npm run lint` và `npm run build` theo thay đổi FE. Viết hướng dẫn ngắn và chuẩn bị phiên bản đã thử trên staging.
- **Mốc bàn giao.** Checklist nghiệm thu đạt, có hướng dẫn bật/tắt tính năng, cách khôi phục và người chịu trách nhiệm xử lý sự cố.

**Cách phối hợp.** BE gửi hợp đồng API và mẫu JSON trước cuối tuần 1. Mỗi người giữ một nhánh tính năng và một PR riêng cho phần mình. FE có thể làm song song với mock. Khi tích hợp, đưa BE và FE lên staging với tính năng tắt, chạy kiểm tra, rồi bật cho nhóm dùng thử. Khi quay lui, dừng giao mới, rà soát các phân công còn hiệu lực và thu hồi có lưu lịch sử nếu cần trước khi đưa hồ sơ về luồng mặc định. Cả hai cùng duyệt các thay đổi về quyền, trạng thái và hợp đồng API.

## 5. Các nâng cấp đề xuất sau bản đầu

1. **P1 — Nhắc việc theo hạn.** BE mở rộng bộ quét quá hạn và thông báo sẵn có để nhắc người nhận trước hạn, chống gửi trùng và xử lý đổi người. FE thêm bộ lọc *Sắp đến hạn* và *Quá hạn* trong **Việc được giao**. Nghiệm thu khi đổi người thì thông báo kế tiếp tới người mới đúng một lần.
2. **P1 — Báo cáo tải công việc.** BE tổng hợp số hồ sơ được giao, đang chờ, đã xử lý và quá hạn theo giảng viên/đơn vị. FE bổ sung bộ lọc thời gian và biểu đồ vào trang báo cáo. Nghiệm thu bằng cách đối chiếu tổng với danh sách hồ sơ trong cùng kỳ và phạm vi.
3. **P2 — Phân công nhiều hồ sơ.** BE trả kết quả theo từng hồ sơ và kiểm tra quyền cho từng mục. FE hiển thị danh sách đã chọn, xác nhận trước khi gửi và cho thử lại các mục thất bại. Ưu tiên thử với nhóm hồ sơ cùng loại bước trước khi mở rộng.
4. **P2 — Tối ưu danh sách chờ.** BE đo thời gian phản hồi theo số hồ sơ, xem lại truy vấn danh sách đang hoạt động và bổ sung phân trang/lọc phía server nếu số liệu cho thấy cần. FE dùng tìm kiếm có debounce và phân trang server. Chốt bộ dữ liệu và số đo trước khi đặt mục tiêu cải thiện.

## 6. Bảo trì định kỳ sau phát hành

- **Hằng tuần.** BE xem tình trạng API/DB, lỗi xử lý hồ sơ và lỗi bộ quét quá hạn. FE rà lỗi đăng nhập, lỗi giao diện khi tải lại dữ liệu và phản hồi người dùng. Hai người phân loại theo mức ảnh hưởng và chọn việc cần sửa trong tuần.
- **Hằng tháng.** BE kiểm tra bản sao lưu bằng một lần phục hồi thử trên môi trường riêng, rà cấu hình và cập nhật dependency theo nhóm nhỏ. FE cập nhật dependency theo nhóm nhỏ, chạy build/lint và kiểm tra các luồng đăng nhập, biểu mẫu, phân công và báo cáo.
- **Trước mỗi bản phát hành.** Chạy smoke test với tài khoản quản trị, giảng viên và tài khoản ngoài phạm vi quyền. Ghi phiên bản BE/FE, phương án quay lui và kết quả kiểm tra. Chốt phạm vi riêng cho Google Login, SMTP, Cloudinary, SmartCA và chuyển Word sang PDF bằng LibreOffice khi các tích hợp này được đưa vào nghiệm thu.
