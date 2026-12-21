# Deploy lên Cloudflare Workers + KV

App gồm giao diện tĩnh (thư mục `dist` sau khi build) và backend Express chạy trong
Cloudflare Worker (`worker/index.ts`), dữ liệu giải đấu lưu ở Cloudflare KV qua
binding `TOURNAMENT_KV` (thay cho Netlify Blobs).

## Việc cần làm một lần

1. `wrangler.jsonc` đã điền sẵn ID của KV namespace bạn đã tạo, với binding
   `TOURNAMENT_KV`. Không cần sửa file này.
2. Đẩy mã lên GitHub nhánh `main`. Cloudflare tự build (`bun run build`) và deploy
   (`npx wrangler deploy`) theo cấu hình sẵn có.
3. (Tùy chọn) Thêm secret trong Dashboard → Worker → **Settings → Variables and Secrets**:
   `ADMIN_PASSCODE` (mật khẩu quản trị cố định), `SESSION_SECRET`, `GEMINI_API_KEY`
   (chỉ cần nếu dùng đọc thông báo bằng giọng AI). Không có các secret này app vẫn chạy;
   lần đầu vào Quản trị sẽ yêu cầu tạo mật khẩu và lưu vào KV.

## Kiểm tra sau khi deploy

- Mở `https://<ten-worker>.workers.dev/api/sync` → phải thấy JSON có
  `"storageMode":"cloudflare-kv"`.
- Mở trang chính → dữ liệu giải đấu tải bình thường, không còn lỗi JSON.

## Lưu ý

- Dữ liệu cũ trên Netlify Blobs không tự chuyển sang KV; app trên Cloudflare bắt đầu
  với dữ liệu mẫu. Muốn giữ dữ liệu cũ cần xuất từ Netlify rồi nạp vào KV key
  `tournament-store-v1`.
- KV là kho lưu trữ nhất quán theo thời gian (eventual consistency): thay đổi từ một
  thiết bị có thể mất vài giây đến khoảng 1 phút mới thấy ở thiết bị khác. App đã
  tự đồng bộ định kỳ qua `/api/sync`.
