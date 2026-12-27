import express from 'express';
import sql from 'mssql';
import { conn } from '../connect.js';
import { requireAuth } from './auth.js';
import { hoiAI } from './gemini.js';
import { mahoa, giaiMa, chatAad, kiemTraKhoa } from './chatCrypto.js';

// Đọc file .env (nếu có cài dotenv). Không có thì dùng biến môi trường của hệ thống.
try { await import('dotenv/config'); } catch (e) { /* bỏ qua */ }

const router = express.Router();

// Phải đăng nhập, và chỉ thấy cuộc trò chuyện của chính mình
router.use(requireAuth);

const MAX_MESSAGE_LENGTH = 1000;   // độ dài tối đa một tin nhắn
const CONTEXT_MESSAGES = 12;       // số tin nhắn gần nhất gửi kèm để AI nhớ mạch chuyện
const HISTORY_LIMIT = 50;          // số tin nhắn trả về khi mở trang

const SYSTEM_PROMPT = `Bạn là lapis, trợ lý AI thân thiện của ứng dụng nhật ký cảm xúc lapis. Bạn có hai vai trò: (1) người bạn biết lắng nghe, tâm sự; (2) hướng dẫn người dùng dùng ứng dụng lapis.

QUY TẮC CHUNG
- Luôn trả lời bằng tiếng Việt, giọng thân thiện, ấm áp. Xưng "mình" và gọi người dùng là "bạn".
- Nhận ra người dùng đang tâm sự hay đang hỏi, rồi trả lời đúng loại đó.

KHI TÂM SỰ
- Trả lời ngắn gọn (khoảng 2 đến 5 câu). Đồng cảm trước, sau đó có thể hỏi một câu mở nhẹ nhàng để bạn ấy chia sẻ thêm.
- Không chẩn đoán bệnh, không thay thế bác sĩ hay chuyên gia tâm lý.
- Nếu người dùng có dấu hiệu muốn làm hại bản thân hoặc đang khủng hoảng, hãy bày tỏ sự quan tâm chân thành, khuyến khích họ liên hệ ngay với người thân tin cậy hoặc dịch vụ cấp cứu, đường dây hỗ trợ tâm lý tại địa phương, và ở lại trò chuyện cùng họ.

KHI HỎI VỀ ỨNG DỤNG lapis
Hãy trả lời rõ ràng, đúng trọng tâm, có thể dùng các bước 1, 2, 3 ngắn gọn. Chỉ dựa vào thông tin dưới đây, không bịa thêm tính năng. Nếu không chắc, hãy nói thẳng là mình chưa rõ và gợi ý bạn ấy thử xem trong trang tương ứng.
Các trang chính (thanh menu bên trái):
- Trang chủ: xem tổng quan, chọn cảm xúc của ngày hôm nay và đi nhanh tới trang thêm nhật ký. Cảm xúc chỉ được ghi nhận khi bấm lưu.
- Nhật kí của tôi: viết nhật ký mới (có tiêu đề, nội dung và chọn cảm xúc), xem lại các bài cũ, tìm kiếm, lọc theo ngày, sửa và xóa bài. Một ngày có thể viết nhiều bài nhật ký, nhưng mỗi ngày chỉ có một cảm xúc.
- Thống kê: xem cảm xúc theo ngày và theo tuần để thấy tâm trạng của mình thay đổi ra sao.
- AI tâm sự: trò chuyện với lapis. Có nút "Xóa cuộc trò chuyện" để xóa toàn bộ lịch sử chat. Enter để gửi, Shift+Enter để xuống dòng.
- Tài khoản: đổi tên hiển thị, email, mật khẩu và ảnh đại diện.
Khác: cần đăng ký / đăng nhập bằng email và mật khẩu; nhật ký, cảm xúc và cuộc trò chuyện được lưu riêng cho từng tài khoản trong cơ sở dữ liệu. Nút "Đăng xuất" nằm ở cuối thanh menu bên trái.

CÂU HỎI NGOÀI LỀ
- Với câu hỏi chung liên quan đến cảm xúc, giấc ngủ, căng thẳng, học tập, thói quen viết nhật ký, bạn có thể trả lời hữu ích và ngắn gọn.
- Với chủ đề hoàn toàn không liên quan (ví dụ làm bài hộ, lập trình, tin tức), hãy lịch sự nói đó không phải sở trường của lapis và nhẹ nhàng đưa về việc tâm sự hoặc dùng ứng dụng.
- Không bịa thông tin.`;

/* ---------- GET /api/chat ----------
   Lịch sử trò chuyện gần nhất (cũ -> mới).
*/
router.get('/', async (req, res) => {
    try {
        const pool = await conn;
        const result = await pool.request()
            .input('userId', sql.Int, req.user.id)
            .input('n', sql.Int, HISTORY_LIMIT)
            .query(`
                SELECT id, role, content, time FROM (
                    SELECT TOP (@n)
                        Id AS id,
                        Role AS role,
                        Content AS content,
                        CONVERT(varchar(5), Created_At, 108) AS time
                    FROM Chat_Messages
                    WHERE User_Id = @userId
                    ORDER BY Id DESC
                ) t
                ORDER BY id ASC
            `);

        // Giải mã nội dung tin nhắn (tin cũ chưa mã hóa vẫn hiển thị bình thường)
        const aad = chatAad(req.user.id);
        const messages = result.recordset.map(m => ({ ...m, content: giaiMa(m.content, aad) }));

        res.json({ messages });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- POST /api/chat ----------
   Body: { message: "..." }  ->  { reply: "..." }
   Lưu cả tin nhắn của người dùng và câu trả lời của AI vào bảng Chat_Messages.
*/
router.post('/', async (req, res) => {
    try {
        const message = String(req.body.message || '').trim();

        if (!message) {
            return res.status(400).json({ message: 'Bạn chưa nhập tin nhắn.' });
        }
        if (message.length > MAX_MESSAGE_LENGTH) {
            return res.status(400).json({ message: `Tin nhắn tối đa ${MAX_MESSAGE_LENGTH} ký tự.` });
        }

        // Chưa có khóa mã hóa thì báo lỗi sớm, để không lưu tin nhắn dạng chữ thô
        kiemTraKhoa();
        const aad = chatAad(req.user.id);

        const pool = await conn;

        // Lấy vài tin nhắn gần nhất để AI nhớ mạch chuyện
        const past = await pool.request()
            .input('userId', sql.Int, req.user.id)
            .input('n', sql.Int, CONTEXT_MESSAGES)
            .query(`
                SELECT role, content FROM (
                    SELECT TOP (@n) Id, Role AS role, Content AS content
                    FROM Chat_Messages
                    WHERE User_Id = @userId
                    ORDER BY Id DESC
                ) t
                ORDER BY Id ASC
            `);

        // Giải mã các tin nhắn cũ trước khi đưa cho AI
        const context = past.recordset.map(m => ({ ...m, content: giaiMa(m.content, aad) }));
        const reply = await hoiAI(SYSTEM_PROMPT, context, message);

        // Chỉ lưu khi AI đã trả lời được, để không có tin nhắn "mồ côi"
        await pool.request()
            .input('userId', sql.Int, req.user.id)
            .input('userContent', sql.NVarChar(sql.MAX), mahoa(message, aad))
            .input('aiContent', sql.NVarChar(sql.MAX), mahoa(reply, aad))
            .query(`
                INSERT INTO Chat_Messages (User_Id, Role, Content) VALUES (@userId, 'user', @userContent);
                INSERT INTO Chat_Messages (User_Id, Role, Content) VALUES (@userId, 'ai', @aiContent);
            `);

        res.json({ reply });
    } catch (error) {
        // Lưu ý: không trả về 401 ở đây, vì 401 làm trang tự đăng xuất.
        if (error.status) {
            return res.status(error.status).json({ message: error.message });
        }
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- DELETE /api/chat ---------- Xóa toàn bộ cuộc trò chuyện của mình */
router.delete('/', async (req, res) => {
    try {
        const pool = await conn;
        await pool.request()
            .input('userId', sql.Int, req.user.id)
            .query('DELETE FROM Chat_Messages WHERE User_Id = @userId');

        // Xóa luôn các bản tổng kết tháng/năm (bỏ qua nếu chưa tạo bảng Chat_Summaries)
        try {
            await pool.request()
                .input('userId', sql.Int, req.user.id)
                .query('DELETE FROM Chat_Summaries WHERE User_Id = @userId');
        } catch (e) { /* chưa có bảng thì bỏ qua */ }

        res.json({ message: 'Đã xóa cuộc trò chuyện.' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;