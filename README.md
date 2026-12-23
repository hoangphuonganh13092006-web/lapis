# Baka (lapis)

Ứng dụng web viết bằng Node.js/Express kết nối SQL Server (`SQLEXPRESS`), có giao diện người dùng (`public/`) và các route API (`router/`).

## Yêu cầu môi trường
- Node.js
- SQL Server / SQLEXPRESS + SSMS
- File `.env` đặt ở thư mục gốc (không commit lên Git)

## Cách chạy local
1. Cài thư viện:
   ```bash
   npm install
Tạo file .env và điền các biến môi trường cần thiết (kết nối DB, API key nếu có).

Khởi tạo bảng/dữ liệu trong SQL Server theo script của dự án.

Chạy server:

Bash
node server.js
Mở http://localhost:3000.
