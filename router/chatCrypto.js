import crypto from 'crypto';

// Đọc file .env (nếu có cài dotenv). Không có thì dùng biến môi trường của hệ thống.
try { await import('dotenv/config'); } catch (e) { /* bỏ qua */ }

/* =========================================================
   Mã hóa nội dung chat bằng AES-256-GCM (thực hiện ở Backend).
   - Khóa 32 byte lấy từ biến môi trường CHAT_ENCRYPT_KEY (64 ký tự hex hoặc base64).
   - Mỗi lần mã hóa dùng một IV ngẫu nhiên 12 byte.
   - GCM có thẻ xác thực (auth tag) nên nếu dữ liệu bị sửa thì giải mã sẽ lỗi.
   - AAD (dữ liệu xác thực kèm theo) gắn với mã người dùng: dòng của người này
     không thể bị chép sang tài khoản người khác để giải mã.
   Định dạng lưu trong cột Content:  enc:v1:<base64( IV | TAG | BẢN MÃ )>
   Nội dung KHÔNG có tiền tố "enc:v1:" được coi là dữ liệu cũ (chưa mã hóa) và vẫn đọc bình thường.
   ========================================================= */

const PREFIX = 'enc:v1:';
const IV_LEN = 12;
const TAG_LEN = 16;

let khoaDaNap;

function layKhoa() {
    if (khoaDaNap !== undefined) return khoaDaNap;

    const raw = String(process.env.CHAT_ENCRYPT_KEY || '').trim().replace(/^["']|["']$/g, '');
    let key = null;

    if (/^[0-9a-fA-F]{64}$/.test(raw)) key = Buffer.from(raw, 'hex');
    else if (raw) key = Buffer.from(raw, 'base64');

    khoaDaNap = key && key.length === 32 ? key : null;
    return khoaDaNap;
}

function loi(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

// Gọi trước khi làm việc tốn kém (như gọi AI) để biết sớm là đã có khóa hay chưa
export function kiemTraKhoa() {
    if (!layKhoa()) {
        throw loi(503, 'Máy chủ chưa cấu hình khóa mã hóa chat. Hãy thêm CHAT_ENCRYPT_KEY (32 byte, dạng hex) vào file .env rồi chạy lại server.');
    }
}

// AAD cho tin nhắn chat của một người dùng
export const chatAad = userId => `baka-chat:${userId}`;

export function daMaHoa(text) {
    return typeof text === 'string' && text.startsWith(PREFIX);
}

export function mahoa(text, aad) {
    kiemTraKhoa();
    const iv = crypto.randomBytes(IV_LEN);
    const cipher = crypto.createCipheriv('aes-256-gcm', layKhoa(), iv);
    cipher.setAAD(Buffer.from(String(aad), 'utf8'));
    const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return PREFIX + Buffer.concat([iv, tag, enc]).toString('base64');
}

// Giải mã thật sự: trả về chuỗi, hoặc null nếu không giải mã được (sai khóa, dữ liệu bị sửa...)
function giaiMaThat(stored, aad) {
    if (!layKhoa()) return null;
    try {
        const buf = Buffer.from(stored.slice(PREFIX.length), 'base64');
        const iv = buf.subarray(0, IV_LEN);
        const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
        const enc = buf.subarray(IV_LEN + TAG_LEN);

        const decipher = crypto.createDecipheriv('aes-256-gcm', layKhoa(), iv);
        decipher.setAAD(Buffer.from(String(aad), 'utf8'));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    } catch (e) {
        return null;
    }
}

// Dùng để hiển thị: dữ liệu cũ (chưa mã hóa) được trả về nguyên văn; lỗi thì trả về câu thông báo
export function giaiMa(stored, aad) {
    if (!daMaHoa(stored)) return stored;
    const text = giaiMaThat(stored, aad);
    if (text !== null) return text;
    return layKhoa()
        ? '[Không giải mã được tin nhắn này]'
        : '[Tin nhắn đã được mã hóa. Máy chủ chưa có khóa để giải mã]';
}

// Dùng khi cần biết chắc có giải mã được hay không: { text, ok }
export function giaiMaHopLe(stored, aad) {
    if (!daMaHoa(stored)) return { text: stored, ok: true };
    const text = giaiMaThat(stored, aad);
    return text === null ? { text: '', ok: false } : { text, ok: true };
}