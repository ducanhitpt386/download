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

## Vượt chặn tự động (không cần cookies)

YouTube hay chặn IP của máy chủ thuê (Render, VPS) với lỗi "Sign in to confirm you're not a bot".
Máy chủ tải tự xử lý, người dùng không phải làm gì:

1. **Đổi kiểu kết nối YouTube**: tự thử lần lượt nhiều "player client" (tv, web_safari, android_vr, mweb...).
2. **Cloudflare WARP**: máy chủ tải tự tạo một kết nối WARP miễn phí (đổi sang IP của Cloudflare) và dùng làm đường dự phòng.
3. **PO Token tự động**: chạy sẵn bộ tạo PO Token (bgutil), yt-dlp tự lấy token để YouTube tin là trình duyệt thật.
4. **Nhớ cách chạy được**: lần sau thử cách đó trước nên nhanh hơn.
5. **Dự phòng Invidious** (bật sẵn): nếu YouTube chặn hết, máy chủ tải nhờ các máy chủ Invidious công khai (IP khác) lấy video, rồi vẫn ghép 4K/MP3 như thường. Danh sách máy chủ tự cập nhật từ api.invidious.io.
6. **Máy chủ dự phòng cobalt** (không bắt buộc): nếu mọi cách đều thất bại, tải qua cobalt. Điền địa chỉ trong admin, mục Vượt chặn.
7. **Cookies** (tắt mặc định): chỉ là phương án cuối cùng, phải bật trong admin, và chỉ dùng cookies của tài khoản phụ.

Tất cả có sẵn trong Dockerfile. Chỉ cần deploy lại máy chủ tải trên Render (Manual Deploy > Deploy latest commit, hoặc Clear build cache & deploy).
Vào admin, bấm **Chẩn đoán lỗi**: hai dòng "Cloudflare WARP" và "Bộ tạo PO Token YouTube" phải có dấu ✓.

Lưu ý: không cách nào bảo đảm 100%, vì YouTube liên tục thay đổi. Nếu IP của Render vẫn bị chặn nặng,
chạy máy chủ tải trên VPS hoặc máy ở nhà (IP dân dụng ít bị chặn hơn), hoặc đặt proxy dân dụng trong admin.
Gói miễn phí Render (512MB RAM) chạy được nhưng hơi chật khi tải 4K; gói Starter ổn định hơn.

## YouTube vẫn chặn trên Render: chạy máy chủ tải ở nhà (miễn phí, ổn định nhất)

IP của Render (và cả Cloudflare WARP) nằm trong danh sách máy chủ thuê nên YouTube hay chặn.
IP mạng gia đình (Viettel, VNPT, FPT...) gần như không bị chặn. Cách chạy trên máy tính ở nhà:

1. Cài **Docker Desktop**.
2. Giải nén code, mở thư mục `backend`, copy `.env.example` thành `.env`, điền 3 dòng (giống trên Render).
3. Mở Terminal tại thư mục `backend`, chạy: `docker compose -f docker-compose.home.yml up -d --build`
4. Chạy: `docker compose -f docker-compose.home.yml logs cloudflared` và tìm địa chỉ dạng `https://xxxx.trycloudflare.com`.
5. Dán địa chỉ đó vào admin > Cài đặt > Địa chỉ máy chủ tải, Lưu. Đồng thời thêm địa chỉ web vào `ALLOWED_ORIGINS` nếu cần.

Máy tính cần bật thì người dùng mới tải được. Địa chỉ trycloudflare đổi mỗi khi khởi động lại (dán lại vào admin);
muốn địa chỉ cố định thì tạo Cloudflare Tunnel có tên miền riêng.

## Khi không tải được nữa

Vào admin, mục **Kiểm tra**: dán link đang lỗi vào ô "Link để thử", bấm **Chẩn đoán lỗi**.
Trang sẽ kiểm tra yt-dlp, ffmpeg, deno, kết nối đến từng nền tảng, chạy thử link, rồi ghi rõ nguyên nhân và cách sửa.
Mỗi nền tảng có nút **Sửa nhanh** (đổi player client YouTube, giả lập trình duyệt Chrome/Safari...).

Các cách sửa thường gặp:

1. Bấm **Cập nhật yt-dlp** (bản mới thường đã sửa lỗi khi nền tảng đổi script).
2. Chưa được thì đổi **Kênh cập nhật** sang `nightly`, lưu, rồi bấm **Cập nhật yt-dlp** lần nữa.
3. YouTube báo "Sign in to confirm you're not a bot": xem mục Vượt chặn tự động ở trên. Cookies chỉ là cách cuối: cài [Get cookies.txt LOCALLY](https://chromewebstore.google.com/detail/get-cookiestxt-locally/cclelndahbckbenkjhflpdbgdldlbecc), đăng nhập tài khoản phụ, Copy, dán vào admin và bật "Cho phép dùng cookies".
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
