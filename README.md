# AutoPilot AI v1.0 – Intelligent Answer Assistant

Công cụ trợ lý phân tích tài liệu, tra cứu đáp án thông minh (Answer Bank + RAG + AI Solver) và tự động điền biểu mẫu web an toàn chạy hoàn toàn **local** trên máy tính cá nhân thông qua Terminal.

> **Nguyên tắc an toàn cốt lõi:** AutoPilot AI **KHÔNG BAO GIỜ** tự động nhấn nút *Submit*, *Nộp bài*, *Confirm* hay vượt qua CAPTCHA/MFA. Người dùng luôn là người kiểm soát thao tác xác nhận cuối cùng.

---

## Tính năng chính

- **Quản lý tài liệu đa định dạng:** Hỗ trợ tải đơn lẻ hoặc hàng loạt (Batch Import) các file `PDF`, `DOCX`, `XLSX`, `CSV`, `JSON`, `TXT`.
- **Answer Engine 3 tầng:**
  1. **Answer Bank:** Khớp câu hỏi chính xác & gần đúng theo ngữ nghĩa, phát hiện câu hỏi trùng lặp.
  2. **Knowledge Base (RAG):** Chia nhỏ tài liệu (chunking), truy xuất ngữ cảnh liên quan và trích dẫn nguồn.
  3. **AI Solver:** Giải thích và suy luận độc lập qua API tương thích chuẩn OpenAI (OpenAI, Gemini, Ollama local...).
- **Browser Automation (Playwright):** Mở Chromium với phiên lưu cục bộ, nhận diện `radio`, `checkbox`, `input`, `textarea`, `select`, hỗ trợ **Preview (`review`)**, **Safe Fill (`fill`)** và **Hoàn tác (`undo`)**.
- **OCR tích hợp (Tesseract.js):** Đọc câu hỏi từ hình ảnh (`vie+eng`).
- **Account Manager & Security Vault:** Mã hóa cục bộ bằng `AES-256-GCM` + `PBKDF2` Master Password, tự động khóa khi không hoạt động, ưu tiên lưu phiên trình duyệt thay vì lưu mật khẩu dạng plaintext.
- **Backup & Restore:** Sao lưu và phục hồi toàn bộ kho dữ liệu cục bộ.
- **Plugin Architecture:** Dễ dàng mở rộng tính năng trong thư mục `src/plugins/custom/`.

---

## Yêu cầu hệ thống

- **Node.js** phiên bản `18.0.0` trở lên (khuyên dùng Node.js 20 LTS).
- **npm** đi kèm với Node.js.

---

## Hướng dẫn cài đặt

### 1. Clone dự án & Cài đặt thư viện
```bash
git clone https://github.com/YOUR_USERNAME/AutoPilotAI.git
cd AutoPilotAI
npm install
npm run setup:browser
```

### 2. Cấu hình biến môi trường
- **macOS / Linux:**
  ```bash
  cp .env.example .env
  ```
- **Windows (PowerShell / CMD):**
  ```powershell
  copy .env.example .env
  ```
Mở file `.env` và điền `AI_API_KEY` (hoặc cấu hình `AI_API_BASE_URL=http://localhost:11434/v1` để chạy hoàn toàn offline với Ollama).

### 3. Khởi chạy
```bash
npm start
```

### 4. Chạy kiểm thử (Unit Tests)
```bash
npm test
```

---

## Hệ thống lệnh Terminal

| Lệnh | Cú pháp | Chức năng |
| :--- | :--- | :--- |
| `help` | `help` | Hiển thị danh sách lệnh |
| `status` | `status` | Kiểm tra trạng thái DB, Browser, Vault, AI |
| `upload` | `upload <path> [answer_bank\|knowledge_base] [profile]` | Tải 1 file hoặc cả thư mục (Batch Import) |
| `files` | `files` | Liệt kê tài liệu đã nạp |
| `ocr` | `ocr <image_path>` | Đọc văn bản câu hỏi từ ảnh (Tesseract.js) |
| `accounts` | `accounts [unlock\|lock\|list\|add\|delete]` | Quản lý kho tài khoản mã hóa |
| `connect` | `connect <URL> [session_name]` | Mở Chromium và truy cập website |
| `login` | `login <session_name>` | Xác nhận & lưu trạng thái phiên đăng nhập |
| `analyze` | `analyze` | Quét câu hỏi và trường nhập liệu trên trang |
| `solve` | `solve [profile]` | Phân tích câu hỏi và đề xuất đáp án |
| `review` | `review` | Xem trước (Preview) đáp án, độ tin cậy, nguồn |
| `fill` | `fill` | Điền đáp án vào web (KHÔNG tự động Submit) |
| `undo` | `undo` | Hoàn tác các thao tác điền gần nhất |
| `history` | `history [limit]` | Xem lịch sử câu hỏi và kết quả |
| `settings` | `settings [key] [value]` | Xem hoặc thay đổi cấu hình (vd: `allow_ai_solver`) |
| `backup` | `backup [output_path]` | Sao lưu dữ liệu cục bộ ra file JSON |
| `restore` | `restore <backup_file>` | Phục hồi dữ liệu từ file backup |
| `clear` | `clear` | Xóa màn hình Terminal |
| `exit` | `exit` | Đóng trình duyệt và thoát an toàn |

---

## Xử lý lỗi thường gặp

1. **Lỗi `better-sqlite3` khi cài đặt trên Windows:** Đảm bảo bạn đang dùng Node.js 20 LTS. Nếu hệ thống yêu cầu build native, cài đặt Visual Studio Build Tools (Desktop development with C++).
2. **Playwright không mở được Chromium:** Chạy lại lệnh `npm run setup:browser`.
3. **Chế độ Offline:** Nếu không có Internet hoặc chưa nhập `AI_API_KEY`, hệ thống vẫn tự động tìm kiếm trong **Answer Bank** cục bộ.
