import express from 'express';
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
    const thread = await pool.query(
        'SELECT id, status FROM feedback_threads WHERE user_id = $1',
        [userId]
    );

    const t = thread.rows[0];
    if (!t) return { status: null, messages: [] };

    const msgs = await pool.query(
        `
            SELECT id AS id, sender AS sender, content AS content,
                   TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS "createdAt"
            FROM feedback_messages
            WHERE thread_id = $1
            ORDER BY id ASC
        `,
        [t.id]
    );

    return { status: t.status, messages: msgs.rows };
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
        const found = await pool.query(
            'SELECT id, status FROM feedback_threads WHERE user_id = $1',
            [req.user.id]
        );

        let thread = found.rows[0];
        let batDau = false; // góp ý mới hoặc mở lại góp ý cũ -> hệ thống tự trả lời

        if (!thread) {
            const created = await pool.query(
                `
                    INSERT INTO feedback_threads (user_id)
                    VALUES ($1)
                    RETURNING id
                `,
                [req.user.id]
            );
            thread = { id: created.rows[0].id, status: 'open' };
            batDau = true;
        } else if (thread.status === 'done') {
            batDau = true; // admin đã xử lý xong, người dùng nhắn tiếp thì mở lại
        }

       await pool.query(
            `
                INSERT INTO feedback_messages (thread_id, sender, content)
                VALUES ($1, 'user', $2)
            `,
            [thread.id, message]
        );

        await pool.query(
            `
                UPDATE feedback_threads
                SET status = 'open', updated_at = NOW()
                WHERE id = $1
            `,
            [thread.id]
        );

        if (batDau) {
            await pool.query(
                `
                    INSERT INTO feedback_messages (thread_id, sender, content) VALUES ($1, 'system', $2)
                `,
                [thread.id, AUTO_REPLY]
            );
        }

        res.status(201).json(await layCuocTroChuyen(pool, req.user.id));
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;