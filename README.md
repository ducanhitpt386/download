# Tải Video Đa Nền Tảng By DucAnhIT

TikTok · Facebook · YouTube. Chất lượng cao nhất: MP4 4K, 2K, MP3. Không Quảng Cáo.

Web tải video chất lượng cao nhất: **MP4 4K có tiếng**, **MP4 4K không tiếng**, **MP4 2K có tiếng**, **MP3**.
Người dùng chọn nền tảng, dán link, bấm tải. Trên điện thoại có nút **Lưu vào Thư viện ảnh**.
Có trang **/admin** để sửa cấu hình khi TikTok/Facebook thay đổi làm lỗi tải, không cần sửa code.

## Kiến trúc

```
Trình duyệt ──► web/ (Next.js trên Vercel)      : giao diện, trang admin, lưu cấu hình (Upstash Redis)
     │
     └────────► backend/ (Docker: yt-dlp + ffmpeg) : lấy thông tin, tải, ghép 4K, chuyển MP3
                    └── tự lấy cấu hình từ Vercel mỗi 60 giây (/api/internal/config)
```

Vì sao cần backend riêng: video chất lượng cao thường tách hình và tiếng thành 2 luồng, phải dùng ffmpeg để ghép.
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

## Tốc độ

- **Tải nhiều luồng**: máy chủ dùng aria2c mở 8 kết nối song song (chỉnh ở admin > Nâng cao > Tốc độ). Nếu tải nhiều luồng lỗi giữa chừng, tự thử lại bằng tải thường.
- **Dùng lại kết quả**: cùng một link và định dạng tải trong 25 phút thì trả file ngay; thông tin video được nhớ 10 phút.
- Khi đi qua WARP (proxy SOCKS), aria2c không dùng được nên tải thường.

Giới hạn của gói Render miễn phí: CPU rất yếu (0,1 CPU), 512MB RAM, ngủ sau 15 phút, lưu trữ tạm.
Tải 4K có thể chậm và đôi khi hết RAM. Muốn nhanh và ổn định hơn:
- Render **Starter** (khoảng 7 USD/tháng): không ngủ, CPU mạnh hơn ~5 lần.
- **VPS** 2 CPU / 4GB RAM (khoảng 4–6 USD/tháng, vd Hetzner, Vultr): nhanh và ổn định nhất cho 4K, chạy Dockerfile này y nguyên.

## Máy chủ tải ngủ (Render miễn phí)

Gói miễn phí của Render ngủ sau 15 phút không dùng. Trang web đã tự xử lý: khi mở trang nó đánh thức máy chủ,
và nếu máy chủ còn ngủ thì nút hiện "Đang khởi động máy chủ tải..." rồi tự thử lại, người dùng không phải bấm lại.

Để máy chủ luôn thức (không phải chờ), bật 1 trong 2 cách:
- **GitHub Actions** (có sẵn trong repo, `.github/workflows/keepalive.yml`): vào repo GitHub > Settings > Secrets and variables > Actions > tab **Variables** > New repository variable, tên `BACKEND_URL`, giá trị là địa chỉ máy chủ tải. Mỗi 10 phút GitHub sẽ gọi máy chủ một lần.
- **UptimeRobot** hoặc **cron-job.org** (miễn phí): tạo một monitor gọi `https://<may-chu>.onrender.com/api/health` mỗi 5–10 phút.

Gói miễn phí có 750 giờ/tháng, đủ chạy 1 máy chủ suốt tháng.

## YouTube: mở trang tải bên ngoài

YouTube chặn IP của mọi máy chủ thuê (Render, Cloudflare WARP, Invidious công khai), nên web này **không tự tải YouTube**.
Tab YouTube có nút **Mở trang tải YouTube**: link người dùng đã dán được chép sẵn, rồi trang tải bên ngoài
(mặc định https://app.ytsave.to/vi2/) mở trong tab mới để họ dán và tải.

Đổi trong admin > Cài đặt > **Trang tải YouTube**:
- **Địa chỉ trang tải**: khi trang này ngừng hoạt động, dán địa chỉ trang khác (phải bắt đầu bằng https://).
- **Cách mở**: "Mở trong tab mới" (ổn định nhất) hoặc "Nhúng ngay trong trang". Nhiều trang không cho nhúng; nếu khung hiện trống, chọn lại tab mới.
- **Dòng giải thích** hiện trên tab YouTube.
- Tắt công tắc YouTube ở mục Nền tảng để ẩn hẳn tab YouTube.

## Khi không tải được nữa

Vào admin, mục **Kiểm tra**: dán link đang lỗi vào ô "Link để thử", bấm **Chẩn đoán lỗi**.
Trang sẽ kiểm tra yt-dlp, ffmpeg, deno, kết nối đến từng nền tảng, chạy thử link, rồi ghi rõ nguyên nhân và cách sửa.
TikTok và Facebook có nút **Sửa nhanh** (giả lập trình duyệt Chrome/Safari...).

Các cách sửa thường gặp:

1. Bấm **Cập nhật yt-dlp** (bản mới thường đã sửa lỗi khi nền tảng đổi script).
2. Chưa được thì đổi **Kênh cập nhật** sang `nightly`, lưu, rồi bấm **Cập nhật yt-dlp** lần nữa.
4. Video Facebook riêng tư/nhóm: dán cookies Facebook.
5. Tham số nâng cao: ô **Tham số yt-dlp** (mỗi dòng một phần), vd
   ```
   --extractor-args
   youtube:player_client=default,web_safari
   ```
6. Đổi cách chọn chất lượng ở mục **Định dạng tải** (cú pháp `-f` và `-S` của yt-dlp).

Lưu ý: bản cập nhật yt-dlp nằm trong container đang chạy. Khi Render/VPS khởi động lại container, nó quay về bản cài lúc build;
nếu cần, bấm cập nhật lại hoặc deploy lại backend (Docker build luôn lấy yt-dlp mới nhất).

## Cài như ứng dụng trên điện thoại

Web là ứng dụng cài được (PWA), có icon riêng, mở toàn màn hình như app thật, không cần App Store.
- **iPhone (Safari):** bấm nút Chia sẻ, chọn **Thêm vào MH chính**. Trang tải tự hiện hướng dẫn này.
- **Android (Chrome):** trang tải hiện nút **Cài đặt**, hoặc vào menu ⋮ chọn **Cài đặt ứng dụng**.
- Mở link từ trong Facebook/TikTok/Zalo, trang sẽ nhắc mở bằng Safari/Chrome để tải và lưu ổn định hơn.

Icon nằm ở `web/public/icons/` (bản gốc `icon.svg`). Muốn đổi icon, thay các file PNG cùng tên và cùng kích thước.

## Lưu vào Thư viện ảnh trên điện thoại

Trình duyệt không có API xin quyền trực tiếp vào thư viện ảnh. Cách chuẩn là dùng bảng chia sẻ của hệ điều hành:
sau khi tải xong, trang hiện nút **Lưu vào Thư viện ảnh**, bấm vào sẽ mở bảng chia sẻ, chọn **Lưu video** (iPhone)
hoặc ứng dụng Ảnh/Thư viện (Android). Lúc đó điện thoại sẽ hỏi quyền truy cập ảnh nếu chưa cấp.
File lớn hơn 1.5GB sẽ tải trực tiếp vào mục Tải xuống để tránh tràn bộ nhớ.

Video 4K đôi khi dùng mã hoá VP9/AV1, một số iPhone đời cũ có thể không mở được trong ứng dụng Ảnh.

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
