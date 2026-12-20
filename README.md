# Sutta Annotator

Ứng dụng web hỗ trợ đọc, tra cứu, chú thích và nghe bài giảng/podcast kinh điển Phật giáo Pali - Việt.

---

## 0. Setup

### Yêu cầu
- Node.js >= 18.x
- npm hoặc pnpm / yarn

### Cài đặt và chạy
```bash
# Cài đặt dependencies
npm install

# Khởi chạy môi trường phát triển (HMR)
npm run dev

# Kiểm tra lint
npm run lint

# Build cho môi trường production
npm run build

# Xem trước bản build
npm run preview
```

---

## 1. Tổng quan tính năng

- **Đọc kinh điển chuyên sâu (Reader):**
  - Hỗ trợ chế độ cuộn liên tục (Scroll Mode) và chế độ lật trang dạng sách (Paged Mode) với thanh điều hướng trang, phím tắt (Mũi tên, PageUp/PageDown, Home/End) và cử chỉ vuốt chạm (Touch swipe).
  - Chế độ đọc tập trung (Deep/Zen Mode - phím F11 / ESC).
  - Tùy chỉnh phong phú: Đổi font (Lora, Times New Roman, Google Sans), cỡ chữ (12px - 28px), màu chú thích, khoảng cách dòng (line height), khoảng cách chữ (letter spacing), độ rộng lề hai bên (whitespace padding), chủ đề màu (Sáng, Tối, Sepia).
  - **Tối ưu hóa hiệu năng văn bản dài (>10.000 – 50.000+ từ):** Native CSS Virtualization (`content-visibility: auto`) giảm tải DOM reflow, thanh tiến trình đọc GPU-accelerated (`transform: scaleX`) triệt tiêu re-render khi cuộn, tính năng lật trang Paged Mode không gây layout-thrashing.
  - Tự động lưu vị trí đọc (auto-bookmarking) và thanh tiến trình đọc trực quan.
  - Tự động cuộn trang với tùy chỉnh tốc độ.
  - Tìm kiếm & Thay thế (Find & Replace) hỗ trợ CSS Custom Highlight API và phím tắt `Ctrl+H`, `Ctrl+D` (giới hạn 500 Range và debounce mượt mà).
- **Hệ thống Chú giải & Chú thích (Annotations):**
  - **Chú thích từ/đoạn văn bản (Anchored Annotations):** Bôi đen chữ trên văn bản để tạo chú thích ngay tại chỗ với popup nhập nhanh (`Ctrl+Enter` để lưu). Hover hoặc click để xem tooltip/sửa/xóa hoặc kéo thả thay đổi vùng chọn chú thích.
  - **Chú giải tự do (Standalone / Unanchored Annotations):** Thêm chú giải trực tiếp ngay trong panel chú giải (Right Sidebar) với nút `+ Thêm chú giải` mà không bắt buộc phải bôi đen văn bản trong khung kinh điển. Hỗ trợ tiêu đề/từ khóa tùy chọn và nội dung chi tiết.
  - **Chống xóa nhầm chú giải:** Cơ chế orphan check thông minh tự động bảo vệ các chú giải tự do khi chỉnh sửa nội dung văn bản kinh điển.
- **Bản giải thích & Tóm tắt (Summary / Commentary tab):**
  - Chuyển đổi nhanh giữa bản kinh gốc và bản giải thích/tóm tắt Markdown với hỗ trợ công thức toán học KaTeX.
  - Nhập liệu siêu tốc 0ms độ trễ (120fps) bằng local state và tự động đồng bộ debounce 800ms / onBlur.
- **Nghe Audio / Podcast:**
  - Phát âm thanh bài giảng/podcast lưu trực tiếp trong IndexedDB của trình duyệt (`idb-keyval`), hỗ trợ tải file audio máy tính lên, điều chỉnh tốc độ đọc (0.8x - 2.0x), tua nhanh/chậm 10 giây và âm lượng.
- **Dữ liệu & Đồng bộ:**
  - Lưu trữ offline an toàn bằng IndexedDB.
  - Sao lưu & Khôi phục file JSON cục bộ.
  - Lưu và khôi phục thư viện qua GitHub Gist hoặc Upstash Redis. Có thể gửi cùng một bản sao lên cả hai nguồn.
  - Sao chép URL chia sẻ trực tiếp mang theo bài kinh và toàn bộ cấu hình hiển thị.
- **Xuất bản:**
  - Xuất bài kinh ra định dạng HTML và Markdown đính kèm đầy đủ chú giải nội dòng và mục "📌 Chú giải chung" ở cuối tài liệu.

---

## 2. Kiến trúc hệ thống

```
src/
├── assets/             # Assets, SVG icons
├── components/
│   ├── PodcastPlayer.jsx   # Widget nghe audio podcast với timeline & speed controls
│   ├── Settings.jsx        # Cài đặt đọc, sao lưu và khôi phục thư viện
│   ├── Sidebar.jsx         # Menu danh sách bài kinh, tìm kiếm kinh, thêm kinh & settings
│   ├── SuttaReader.jsx     # Trình đọc kinh chính (Scroll / Paged, Tooltip, FullEditor, FindReplace)
│   └── UploadModal.jsx     # Modal tải lên bài kinh mới từ file txt/md hoặc nhập trực tiếp
├── context/
│   └── AppContext.jsx      # Global React Context quản lý dữ liệu kinh, chú thích, settings & URL hash state
├── data/
│   └── initialData.js      # Dữ liệu kinh mẫu ban đầu
├── App.jsx                 # AppShell, Topbar, Toolbar, Right Sidebar chú giải & Export logic
├── index.css               # Toàn bộ CSS theme, layout, paged mode, animations & responsive styling
└── main.jsx                # Entry point React 19
```

- **Stack kỹ thuật:** React 19, Vite 8, IndexedDB (`idb-keyval`), React-Markdown, Remark-Math, Rehype-KaTeX.
- **State Management & Persistence:** `AppContext` kết hợp lưu trữ không đồng bộ qua `idb-keyval` (IndexedDB) có cơ chế Debounce 1.200ms và Emergency Flush an toàn (`beforeunload` & `visibilitychange`), đồng bộ trạng thái hai chiều qua URL Hash Parameter.

---

## 3. Các component

- `AppShell` (`src/App.jsx`): Điều phối layout tổng thể, topbar, thanh công cụ đọc (toolbar), phím tắt F11, xuất file HTML/Markdown và Right Sidebar quản lý chú giải (được bọc memo).
- `SuttaReader` (`src/components/SuttaReader.jsx`): Trình đọc kinh điển hỗ trợ 2 chế độ (Paged Mode / Scroll Mode), `FullEditor` contentEditable kèm cơ chế bắt vùng chọn mark, `AnnotationPopup`, `AnnotationTooltip`, `FindReplaceBar` (debounced & range-capped), và bộ đếm từ siêu tốc O(N).
- `ReadingProgressBar` (`src/components/SuttaReader.jsx`): Component thanh tiến trình đọc tách biệt hoàn toàn khỏi state re-render của Reader, điều khiển GPU qua `transform: scaleX`.
- `Sidebar` (`src/components/Sidebar.jsx`): Sidebar bên trái hiển thị danh sách bài kinh, tìm kiếm thời gian thực, thêm bài kinh và chuyển tới màn hình Cài đặt (được bọc `React.memo`).
- `Settings` (`src/components/Settings.jsx`): Quản lý tùy chỉnh đọc, xuất/nhập JSON và sao lưu qua Gist hoặc Upstash.
- `UploadModal` (`src/components/UploadModal.jsx`): Modal nhập bài kinh mới bằng cách kéo thả file hoặc nhập trực tiếp theo cú pháp Section/Paragraph, tự sinh `htmlContent` chuẩn tối ưu.
- `PodcastPlayer` (`src/components/PodcastPlayer.jsx`): Trình phát audio nổi tích hợp lưu trữ offline qua IndexedDB.

---

## 4. Các task đã làm

### [2026-12-13] Ảnh dán trong Bản giải thích trên điện thoại

Khi bài chỉ còn mã ảnh, trình đọc và trình sửa tìm ảnh cùng mã trong các bản cá nhân đã tải. Nếu vẫn thiếu ảnh, người dùng đã đăng nhập có thể bấm **Đồng bộ lại**. Đã kiểm tra trên Chrome giả lập điện thoại ở chế độ cuộn và lật trang với thư viện thử nghiệm.

### [2026-09-15] Tối ưu hóa hiệu năng toàn diện cho văn bản dài (8 Trụ cột) & Hardening `(EXE)`
- **Mode / Type / Action / Lane:** EXE / PERF / EXECUTE / FLOW
- **Tóm tắt:** Xóa bỏ triệt để hiện tượng giật, lag, đơ khi cuộn/lật trang và load chậm đối với các bản kinh văn bản dài (>10.000 – 50.000+ từ) qua 8 trụ cột tối ưu hóa kèm rà soát vá lỗi chuyên sâu.
- **Thay đổi chính:**
  1. **Tách thanh tiến trình đọc & GPU Acceleration:** Tách `ReadingProgressBar` ra khỏi React State của `SuttaReader`, cập nhật trực tiếp qua GPU transform `scaleX` với `transform-origin: left`, đồng bộ tức thì khi đổi bài kinh (`suttaId`), khi đổi kích thước màn hình (`ResizeObserver` + `window resize`) và cuộn mượt bằng native scroll listener / rAF.
  2. **Native CSS Virtualization an toàn:** Kích hoạt `.editor-area:not(.paged-mode) .sutta-paragraph { content-visibility: auto; contain-intrinsic-size: auto 1.6em; }` và cô lập triệt để `.paged-mode .sutta-paragraph { content-visibility: visible !important; }`, bảo vệ 100% layout chia cột CSS Multi-column không bị cắt trang hay tính toán sai.
  3. **Tắt Spellcheck & Chống Race Condition Nhập liệu Tóm tắt:** Thêm `spellCheck={false}` cho `.full-editor` và `textarea` tóm tắt; đưa `textarea` sang local state (`localSummary`) với cơ chế cản phá race condition (chống debounce ghi đè phím gõ dở) và đồng bộ tức thì khi `onBlur` / Find & Replace.
  4. **Triệt tiêu Layout Thrashing ở Paged Mode:** Xóa bỏ inline `column-width`, thay thế chuỗi timer `setTimeout` bằng `document.fonts.ready` + `ResizeObserver` + `requestAnimationFrame`, ref-based wheel/keyboard/touch navigation và slider kéo trang cập nhật số trang trực tiếp trong thời gian thực khi kéo và lật trang khi nhả chuột (`onPointerUp`/`onKeyUp`).
  5. **Bảo vệ IndexedDB & Chống mất dữ liệu (Zero Data Loss):** Debounce 1.200ms cho việc ghi `sutta-suttas` trong `AppContext.jsx` kèm cơ chế Emergency Flush trên `beforeunload` và `visibilitychange` (`hidden`), đồng bộ `suttasRef` theo pha render tức thời và bỏ ghi dư thừa lúc khởi động.
  6. **Đếm từ siêu tốc O(N) & Tránh tính toán lặp:** Thuật toán `countWordsFastFromHtml` duyệt trực tiếp ký tự O(N) không cấp phát mảng phụ, xử lý chuẩn thực thể HTML `&nbsp;`; memoize `readingTime` độc lập với vị trí cuộn `scrollPosition`.
  7. **Khởi tạo sẵn HTML Content & Chống XSS:** Tự sinh `htmlContent` chuẩn từ `UploadModal.jsx` với bộ lọc ký tự đặc biệt HTML (`escapeHtml`), triệt tiêu lặp lại hàm `migrateText`.
  8. **Kiểm soát Range Search & Memo hóa:** Giới hạn 500 Ranges & debounce 250ms cho `FindReplaceBar`, hỗ trợ highlight trên cả markdown-body, thay thế chuỗi nguyên bản (chống lỗi ký tự `$` trong regex replacer), đồng bộ tự động `htmlContent` khi xóa chú thích từ Right Sidebar, bọc `useMemo`/`useCallback` cho `AppContext` Provider value và `React.memo` cho `Sidebar`, `RightSidebarAnnotations`.
- **Files / areas chạm:** `src/components/SuttaReader.jsx`, `src/context/AppContext.jsx`, `src/index.css`, `src/components/UploadModal.jsx`, `src/components/Sidebar.jsx`, `src/App.jsx`, `src/components/PodcastPlayer.jsx`, `src/components/Settings.jsx`, `README.md`.
- **Verify:** `npm run build` thành công mã thoát 0; `npm run lint` 0 lỗi / 0 cảnh báo.

### [2026-08-29] Bổ sung tính năng điền nội dung vào khung chú giải không cần chọn nội dung ở khung kinh điển `(FAST)`
- **Mode / Type / Action / Lane:** FEATURE / FEATURE / EXECUTE / FAST
- **Tóm tắt:** Cho phép người dùng trực tiếp thêm chú giải tự do (standalone / unanchored commentary) ngay tại khung chú giải (Right Sidebar) mà không bắt buộc phải bôi đen văn bản trong khung kinh điển.
- **Thay đổi chính:**
  - Mở rộng `AppContext.jsx` hỗ trợ `addAnnotation` với tham số cờ `standalone: true`.
  - Nâng cấp `AnnotationPopup` trong `SuttaReader.jsx` hỗ trợ chế độ chú giải tự do với trường nhập tiêu đề/từ khóa (tùy chọn) và nội dung chú giải chi tiết.
  - Cập nhật cơ chế phát hiện orphan marks trong `SuttaReader.jsx` để bảo vệ các chú giải tự do, không bị cảnh báo xóa nhầm khi chỉnh sửa văn bản kinh điển.
  - Thêm nút `+ Thêm chú giải` trên Right Sidebar trong `App.jsx`, hiển thị badge phân biệt chú giải tự do (📌) và hỗ trợ thao tác Sửa ✎, Xóa ✕.
  - Bổ sung mục "📌 Chú giải chung" khi xuất bản file HTML (`handleExportHtml`) và Markdown (`handleExportMd`).
  - Migrate `README.md` sang cấu trúc chuẩn Vibecode Flow 5 mục cốt lõi.
- **Files / areas chạm:** `src/context/AppContext.jsx`, `src/components/SuttaReader.jsx`, `src/App.jsx`, `README.md`
- **Ảnh hưởng README:** §1, §3, §4
- **Verify:** `npm run build` thành công mã thoát 0; kiểm tra logic render, event dispatching và export.

---

## 5. Các task chưa làm

- [ ] Hỗ trợ phân loại / gắn thẻ tag cho các chú giải (ví dụ: Thuật ngữ Pali, Điển tích, Triết học).
- [ ] Tính năng tìm kiếm nhanh trong danh sách chú giải của bài kinh.
- [ ] Hỗ trợ xuất riêng danh mục chú giải ra định dạng PDF / Excel / Word.

## 6. API thư viện kinh dùng chung

Đăng nhập Google bằng tài khoản chủ thư viện trên máy chủ muốn công bố. Trong trình đọc, chọn **Xuất file → Công bố qua API** (trên điện thoại, mở bảng công cụ). Kiểm tra tiêu đề, phụ đề và văn bản rồi chọn **Công bố**. Sao chép liên kết JSON hiện ra để chia sẻ. Người đọc không cần khóa. Nếu chưa đăng nhập, có thể dùng `SUTTA_API_KEY` khi máy chủ đã cấu hình khóa này. Liên kết localhost chỉ dùng trên máy đang chạy ứng dụng.

Bản công khai là bản chụp tại thời điểm gửi. Để đăng lại sau khi sửa, mở cùng mục, kiểm tra liên kết bản hiện tại rồi chọn **Cập nhật bản công khai**. Thao tác này giữ nguyên tóm tắt đã có trên máy chủ. Ứng dụng không gửi tóm tắt cá nhân, chú giải, âm thanh hay vị trí đọc. Xóa bài trong trình duyệt không gỡ bài khỏi API.

| Phương thức | Đường dẫn | Công dụng |
| --- | --- | --- |
| `GET` | `/api/suttas` | Liệt kê ID, tiêu đề và phiên bản. Thêm `?include=content` để nhận cả nội dung. |
| `GET` | `/api/suttas/{id}` | Đọc một bài và lấy `ETag` cho lần cập nhật tiếp theo. |
| `POST` | `/api/suttas` | Tạo bài mới với `id`, `title` và `text`. |
| `PATCH` | `/api/suttas/{id}` | Cập nhật các trường được gửi. Gửi `If-Match` với giá trị `ETag` từ lần đọc gần nhất. |

`type` nhận `sutta` (mặc định) hoặc `docs` (tài liệu). `text` là nội dung bài đọc, `summary` là bản giải thích Markdown và `subtitle` là phụ đề. `format` nhận `markdown` (mặc định) hoặc `plain`. Đọc công khai. Tạo và sửa dùng `Authorization: Bearer <SUTTA_API_KEY>` cùng `Content-Type: application/json`. Khi nhận `412`, đọc lại bài và kiểm tra nội dung mới trước khi gửi bản cập nhật. `428` báo thiếu `If-Match`.

```http
PATCH /api/suttas/dhp-1
Authorization: Bearer <SUTTA_API_KEY>
Content-Type: application/json
If-Match: "1"

{"summary":"Bản giải thích cập nhật."}
```

- **Phát triển:** Đặt `SUTTA_API_KEY` trong `.env.local` rồi chạy `npm run dev`. API tại `http://localhost:5173/api/suttas` ghi vào `sutta-store.local`.
- **Cloudflare Workers:** Khai báo `SUTTA_API_KEY`, `UPSTASH_REDIS_REST_URL` và `UPSTASH_REDIS_REST_TOKEN` trong **Settings → Variables and Secrets** của Worker. Chạy `npm run build` và `npx wrangler deploy` để triển khai ứng dụng và API. [Cloudflare Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) · [Upstash Redis REST API](https://upstash.com/docs/redis/features/restapi)
- **Dữ liệu:** API khởi tạo từ hai bài mẫu. Trình đọc tải phiên bản API khi mở hoặc tải lại trang. Một bài đã sửa cục bộ được ưu tiên trên trình duyệt đó. Bài nhập riêng, chú thích cá nhân, âm thanh và cài đặt thuộc thư viện trình duyệt. Để đưa một bài cục bộ vào thư viện dùng chung, gửi phần nội dung muốn công bố qua `POST`.

## 7. Sao lưu thư viện cá nhân

Ứng dụng ghi thư viện vào IndexedDB trong lúc sử dụng. Các thao tác sao lưu đám mây nằm ở **Cài đặt → Dữ liệu & Đồng bộ**. Bản sao JSON gồm các bài trong thư viện hiện tại, cùng nội dung, tóm tắt, chú thích và vị trí đọc được ghi trong từng bài. Tệp âm thanh lưu ngoại tuyến và các cài đặt ứng dụng nằm ngoài bản sao.

- **Gist:** Dùng GitHub Token và Gist ID hiện có. Bản sao vẫn lưu trong `sutta-backup.json`.
- **Upstash Redis:** Cấu hình `SUTTA_BACKUP_KEY` bằng một khóa ngẫu nhiên riêng trong phần **Variables and Secrets** của Worker rồi triển khai. API dùng `UPSTASH_REDIS_REST_URL` và `UPSTASH_REDIS_REST_TOKEN` ở máy chủ. Nhập giá trị `SUTTA_BACKUP_KEY` vào ô **Khóa sao lưu Upstash** trên thiết bị cần truy cập bản sao.
- **Phát triển:** Đặt ba biến trên trong `.env.local` trước khi chạy `npm run dev`. Dùng cơ sở dữ liệu thử nghiệm để tránh ghi đè bản sao đang sử dụng.
- **Lưu và khôi phục:** Bấm **Lưu lên cả hai** để gửi bản sao và xem kết quả từng nguồn. Để khôi phục, chọn nguồn cần tải rồi xác nhận thay thế thư viện trên thiết bị. Gist và Upstash lưu bản sao độc lập. Mỗi cơ sở dữ liệu Upstash giữ một bản mới nhất, tối đa 4 MiB.

## 8. Đăng nhập Google và thư viện cá nhân

Cloudflare Worker xác thực Google OpenID Connect và lưu phiên cùng thư viện cá nhân trong Upstash. Mỗi tài khoản thấy bài đã nhập, chỉnh sửa, chú giải, tóm tắt, ảnh nhúng, vị trí đọc và cài đặt đọc của mình khi mở cùng URL trên thiết bị khác. Thay đổi được đồng bộ tự động. Nếu hai thiết bị cùng sửa một bài hoặc một tùy chỉnh, có thể chọn phiên bản trong **Cài đặt → Dữ liệu & Đồng bộ**. Thư viện lớn được truyền theo nhóm bài kinh, tối đa 24 MiB cho mỗi lần gửi. Phiên bản mới xuất hiện trên các thiết bị sau khi máy chủ nhận đủ các nhóm. Các tệp podcast lưu trong trình duyệt đã tải tệp.

Khi chỉ đổi vị trí đọc, trình duyệt gửi các vị trí đã đổi trong một yêu cầu riêng. Upstash lưu vị trí đọc và phiên bản đồng bộ ở một khóa riêng. Lần lưu toàn bộ thư viện tiếp theo hợp nhất vị trí đọc vào bản mới và xóa khóa riêng trong cùng thao tác. Sau khi xác nhận tài khoản, ứng dụng mở thư viện từ IndexedDB và kiểm tra phiên bản ở nền bằng ETag. Khi máy chủ trả HTTP 304, ứng dụng giữ nguyên bản trên máy. Tab mới có thể dùng lại bản đã đồng bộ của cùng tài khoản. Bản nháp chưa gửi vẫn thuộc tab đang chỉnh sửa. Khi chưa có bản lưu, cần xác minh khóa sao lưu cũ hoặc mở liên kết tới bài chưa có trên máy, ứng dụng chờ máy chủ phản hồi. Khi mở bài đã có sẵn trong thư viện, danh mục công khai cập nhật ở nền.

### Bật trên Cloudflare

1. Tạo OAuth Client loại **Web application** trong Google Auth Platform. Đăng ký URL chuyển hướng gồm tên miền chính xác của Worker và đường dẫn `/api/auth/google/callback`. Chỉ yêu cầu phạm vi `openid email`. Chọn **External** nếu cần đăng nhập bằng các tài khoản Google bên ngoài tổ chức.
2. Trong **Workers & Pages → sutta → Settings → Variables and Secrets**, đặt `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` và `SUTTA_APP_ORIGIN` (ví dụ `https://sutta.example.com`, bỏ dấu gạch chéo cuối). Giữ hai biến Upstash hiện có.
3. Đặt `SUTTA_OWNER_GOOGLE_EMAIL` thành email Google đã xác nhận của chủ thư viện cũ. Khi tài khoản đó đăng nhập lần đầu, Worker tự gắn bản sao Upstash cũ với ID Google và giữ lại bản sao gốc. Nếu chưa đặt email, ứng dụng chỉ nhận chủ thư viện từ một phiên Google trên trình duyệt đã có khóa sao lưu Upstash đúng. Gán chủ thư viện diễn ra một lần.
4. Chạy `npm run build` và `npx wrangler deploy`. Xác minh `GET /api/auth/session` trả về `enabled: true` trên tên miền chính.

### Dữ liệu còn ở máy cũ

Nếu trình duyệt máy cũ còn khóa sao lưu hợp lệ, tài khoản chủ tự nhận phần dữ liệu trên máy đó khi đăng nhập. Người dùng cũng có thể vào **Cài đặt → Dữ liệu & Đồng bộ → Nhập thư viện trên máy này** và xác nhận email nhận dữ liệu. Bài trùng ID có nội dung khác sẽ được giữ thêm như một bản nhập. Sau khi nhập, nguồn dữ liệu trên trình duyệt đó được gắn với tài khoản nhận.

Khi phát triển bằng Vite, đặt các biến máy chủ trong `.env.local` và dùng một Upstash thử nghiệm. Đăng ký URL callback phát triển riêng, chẳng hạn `http://localhost:5173/api/auth/google/callback`. Chạy `node --test test/accountSync.test.js` để kiểm tra cách ly tài khoản, nhập bản sao cũ và xử lý ghi đồng thời.
