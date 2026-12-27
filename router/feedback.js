import express from 'express';
import sql from 'mssql';
import { conn } from '../connect.js';
import { requireAuth } from './auth.js';

const router = express.Router();

// Phải đăng nhập, và chỉ thấy cuộc trò chuyện phản hồi của chính mình
router.use(requireAuth);

const MAX_LENGTH = 1000;

// Câu hệ thống tự trả lời khi người dùng bắt đầu (hoặc mở lại) một góp ý
const AUTO_REPLY =
    'Cảm ơn bạn đã góp ý! 🌷 Hệ thống đã ghi nhận và chuyển tới quản trị viên. ' +
    'Quản trị viên sẽ trả lời bạn ngay tại đây sớm nhất có thể.';

async function layCuocTroChuyen(pool, userId) {
    const thread = await pool.request()
        .input('userId', sql.Int, userId)
        .query('SELECT Id, Status FROM Feedback_Threads WHERE User_Id = @userId');

    const t = thread.recordset[0];
    if (!t) return { status: null, messages: [] };

    const msgs = await pool.request()
        .input('threadId', sql.Int, t.Id)
        .query(`
            SELECT Id AS id, Sender AS sender, Content AS content,
                   CONVERT(varchar(16), Created_At, 120) AS createdAt
            FROM Feedback_Messages
            WHERE Thread_Id = @threadId
            ORDER BY Id ASC
        `);

    return { status: t.Status, messages: msgs.recordset };
}

// Lưu ý: không trả về 401 ở đây, vì 401 làm trang tự đăng xuất.

/* ---------- GET /api/feedback ---------- Cuộc trò chuyện của tôi với admin */
router.get('/', async (req, res) => {
    try {
        const pool = await conn;
        res.json(await layCuocTroChuyen(pool, req.user.id));
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- POST /api/feedback ---------- Body: { message } */
router.post('/', async (req, res) => {
    try {
        const message = String(req.body.message || '').trim();
        if (!message) {
            return res.status(400).json({ message: 'Bạn chưa nhập nội dung.' });
        }
        if (message.length > MAX_LENGTH) {
            return res.status(400).json({ message: `Nội dung tối đa ${MAX_LENGTH} ký tự.` });
        }

        const pool = await conn;
        const found = await pool.request()
            .input('userId', sql.Int, req.user.id)
            .query('SELECT Id, Status FROM Feedback_Threads WHERE User_Id = @userId');

        let thread = found.recordset[0];
        let batDau = false; // góp ý mới hoặc mở lại góp ý cũ -> hệ thống tự trả lời

        if (!thread) {
            const created = await pool.request()
                .input('userId', sql.Int, req.user.id)
                .query(`
                    INSERT INTO Feedback_Threads (User_Id) OUTPUT INSERTED.Id VALUES (@userId)
                `);
            thread = { Id: created.recordset[0].Id, Status: 'open' };
            batDau = true;
        } else if (thread.Status === 'done') {
            batDau = true; // admin đã xử lý xong, người dùng nhắn tiếp thì mở lại
        }

        await pool.request()
            .input('threadId', sql.Int, thread.Id)
            .input('content', sql.NVarChar(sql.MAX), message)
            .query(`
                INSERT INTO Feedback_Messages (Thread_Id, Sender, Content) VALUES (@threadId, 'user', @content);
                UPDATE Feedback_Threads SET Status = 'open', Updated_At = SYSDATETIME() WHERE Id = @threadId;
            `);

        if (batDau) {
            await pool.request()
                .input('threadId', sql.Int, thread.Id)
                .input('content', sql.NVarChar(sql.MAX), AUTO_REPLY)
                .query(`
                    INSERT INTO Feedback_Messages (Thread_Id, Sender, Content) VALUES (@threadId, 'system', @content)
                `);
        }

        res.status(201).json(await layCuocTroChuyen(pool, req.user.id));
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;