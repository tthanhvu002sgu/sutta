# Kiểm thử lưu nội dung khi khóa và chưa khóa

Thực hiện trên trình duyệt desktop ở chế độ cuộn. Dùng bài thử trong thư viện trên máy khi chưa đăng nhập. Sau thao tác lưu, đợi ít nhất 2 giây trước khi tải lại trang để IndexedDB ghi xong.

| Mã | Thao tác | Kết quả mong đợi |
| --- | --- | --- |
| TC-01 | Mở bài thử. Thêm `Nội dung lưu khi chưa khóa` vào thân bài rồi nhấp ra ngoài vùng soạn thảo. Đợi và tải lại trang. | Bài mở ở trạng thái chưa khóa và cho phép nhập ngay. Sau khi tải lại, nội dung đã thêm vẫn còn, nút hiện **Khóa** và vùng soạn thảo có thể chỉnh sửa. |
| TC-02 | Mở bài thử. Thêm `Nội dung lưu trước khi khóa` vào thân bài. Giữ con trỏ trong vùng soạn thảo và nhấn `Ctrl+Alt+L`. Thử gõ thêm sau khi khóa. Đợi và tải lại trang. | Khi khóa, nút hiện **Đã khóa** và thao tác gõ thêm không sửa được thân bài. Sau khi tải lại, nội dung nhập trước khi khóa vẫn còn, nội dung thử gõ lúc khóa không xuất hiện và bài mở ở trạng thái mặc định chưa khóa. |

Lặp lại TC-02 bằng nút **Khóa** trên thanh công cụ, với một đoạn văn bản khác để kiểm tra lần lưu mới.
