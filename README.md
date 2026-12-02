# Tải Video Đa Nền Tảng By DucAnhIT

TikTok · Facebook · YouTube. Chất lượng cao nhất: MP4 4K, 2K, MP3. Không Quảng Cáo.

Web tải video chất lượng cao nhất: **MP4 4K có tiếng**, **MP4 4K không tiếng**, **MP4 2K có tiếng**, **MP3**.
Người dùng chọn nền tảng, dán link, bấm tải. Trên điện thoại có nút **Lưu vào Thư viện ảnh**.
Có trang **/admin** để sửa cấu hình khi YouTube/TikTok/Facebook thay đổi làm lỗi tải, không cần sửa code.

## Kiến trúc

```
Trình duyệt ──► web/ (Next.js trên Vercel)      : giao diện, trang admin, lưu cấu hình (Upstash Redis)
     │
     └────────► backend/ (Docker: yt-dlp + ffmpeg) : lấy thông tin, tải, ghép 4K, chuyển MP3
                    └── tự lấy cấu hình từ Vercel mỗi 60 giây (/api/internal/config)
```

Vì sao cần backend riêng: YouTube luôn tách hình 4K và tiếng thành 2 luồng, phải dùng ffmpeg để ghép.
Hàm serverless của Vercel bị giới hạn thời gian chạy và chỉ trả về tối đa khoảng 4.5MB, nên không làm được việc này.
Backend có thể chạy miễn phí trên Render, hoặc Railway, Fly.io, VPS bất kỳ có Docker.

## Triển khai

### 1. Vercel (giao diện + admin)

1. Vào Vercel, **Add New > Project**, chọn repo này.
2. **Root Directory**: chọn `web`. Framework tự nhận Next.js.
3. Thêm **Environment Variables**:
   - `BACKEND_SECRET`: một chuỗi ngẫu nhiên dài (dùng chung với backend).
   - `SESSION_SECRET`: một chuỗi ngẫu nhiên dài khác.
4. Deploy.
5. Vào project trên Vercel, tab **Storage > Create Database > Upstash (Redis)**, tạo bản miễn phí và **Connect** vào project.
   Vercel sẽ tự thêm `KV_REST_API_URL` và `KV_REST_API_TOKEN`. Bấm **Redeploy** một lần.

Tạo chuỗi ngẫu nhiên: `openssl rand -hex 32` hoặc dùng trang tạo mật khẩu bất kỳ.

### 2. Backend (Render, miễn phí)

1. Vào Render, **New > Blueprint**, chọn repo này (dùng file `render.yaml`).
   Hoặc **New > Web Service**, chọn repo, Runtime **Docker**, Root Directory `backend`.
2. Điền biến môi trường:
   - `CONFIG_URL` = `https://<ten-app>.vercel.app/api/internal/config`
   - `BACKEND_SECRET` = giống hệt bên Vercel
   - `ALLOWED_ORIGINS` = `https://<ten-app>.vercel.app`
3. Sau khi chạy, copy địa chỉ backend (vd `https://video-downloader-backend.onrender.com`).

Gói miễn phí của Render ngủ sau 15 phút không dùng (lần đầu mở lại chờ khoảng 1 phút) và có 512MB RAM.
Nếu tải 4K nhiều, nên dùng VPS hoặc gói trả phí.

### 3. Nối web với máy chủ tải (sửa lỗi "Máy chủ tải chưa sẵn sàng")

1. Trên trang web, bấm nút **Đăng nhập** góc trên bên phải (hoặc mở `/admin`). Mật khẩu mặc định **29081989@**.
2. Mục **Chung**, ô **Địa chỉ máy chủ tải**: dán địa chỉ backend ở bước 2 (vd `https://video-downloader-backend.onrender.com`). Bấm **Lưu cấu hình**.
3. Mục **Kiểm tra**, bấm **Kiểm tra kết nối**. Tất cả phải có dấu ✓ xanh; dòng nào đỏ đều ghi kèm cách sửa.
4. Mục **Bảo mật**: đổi mật khẩu.

Cách khác: đặt biến `BACKEND_URL` trên Vercel thì không cần nhập trong admin.

Mật khẩu chỉ lưu dạng băm (scrypt), không lưu dạng chữ. Có thể đặt sẵn bằng biến `ADMIN_PASSWORD_HASH` trên Vercel.

## Khi không tải được nữa

Vào admin, mục **Kiểm tra**: dán link đang lỗi vào ô "Link để thử", bấm **Chẩn đoán lỗi**.
Trang sẽ kiểm tra yt-dlp, ffmpeg, deno, kết nối đến từng nền tảng, chạy thử link, rồi ghi rõ nguyên nhân và cách sửa.
Mỗi nền tảng có nút **Sửa nhanh** (đổi player client YouTube, giả lập trình duyệt Chrome/Safari...).

Các cách sửa thường gặp:

1. Bấm **Cập nhật yt-dlp** (bản mới thường đã sửa lỗi khi nền tảng đổi script).
2. Chưa được thì đổi **Kênh cập nhật** sang `nightly`, lưu, rồi bấm **Cập nhật yt-dlp** lần nữa.
3. YouTube báo "Sign in to confirm you're not a bot": dán **cookies** YouTube (xuất bằng tiện ích trình duyệt "Get cookies.txt LOCALLY" từ một tài khoản phụ), hoặc đặt **Proxy**.
4. Video Facebook riêng tư/nhóm: dán cookies Facebook.
5. Tham số nâng cao: ô **Tham số yt-dlp** (mỗi dòng một phần), vd
   ```
   --extractor-args
   youtube:player_client=default,web_safari
   ```
6. Đổi cách chọn chất lượng ở mục **Định dạng tải** (cú pháp `-f` và `-S` của yt-dlp).

Lưu ý: bản cập nhật yt-dlp nằm trong container đang chạy. Khi Render/VPS khởi động lại container, nó quay về bản cài lúc build;
nếu cần, bấm cập nhật lại hoặc deploy lại backend (Docker build luôn lấy yt-dlp mới nhất).

## Lưu vào Thư viện ảnh trên điện thoại

Trình duyệt không có API xin quyền trực tiếp vào thư viện ảnh. Cách chuẩn là dùng bảng chia sẻ của hệ điều hành:
sau khi tải xong, trang hiện nút **Lưu vào Thư viện ảnh**, bấm vào sẽ mở bảng chia sẻ, chọn **Lưu video** (iPhone)
hoặc ứng dụng Ảnh/Thư viện (Android). Lúc đó điện thoại sẽ hỏi quyền truy cập ảnh nếu chưa cấp.
File lớn hơn 1.5GB sẽ tải trực tiếp vào mục Tải xuống để tránh tràn bộ nhớ.

Video 4K của YouTube dùng mã hoá VP9/AV1 (YouTube không có H.264 ở 4K), một số iPhone đời cũ có thể không mở được trong ứng dụng Ảnh.

## Chạy thử trên máy

```bash
# Backend
cd backend && pip install -r requirements.txt
BACKEND_SECRET=dev CONFIG_URL=http://localhost:3000/api/internal/config uvicorn app.main:app --port 8000

# Web
cd web && npm install
BACKEND_SECRET=dev npm run dev
# Mở http://localhost:3000/admin, đặt Địa chỉ backend = http://localhost:8000
```

Tham khảo: [Tyrrrz/YoutubeDownloader](https://github.com/Tyrrrz/YoutubeDownloader), [yt-dlp](https://github.com/yt-dlp/yt-dlp).
Chỉ tải nội dung bạn có quyền sử dụng.
