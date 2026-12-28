import express from 'express';
import { conn } from '../connect.js';
import { requireAuth } from './auth.js';

const router = express.Router();

/* ---------- Middleware: chỉ admin mới đi tiếp ----------
   Vai trò được đọc từ database mỗi lần gọi (không tin dữ liệu trên trình duyệt).
   Lưu ý: trả về 403 (không phải 401), vì 401 làm trang tự đăng xuất.
*/
export async function requireAdmin(req, res, next) {
    try {
        const pool = await conn;
        const r = await pool.query(
            'SELECT role FROM users WHERE id = $1',
            [req.user.id]
        );

        if (!r.rows[0] || r.rows[0].role !== 'admin') {
            return res.status(403).json({ message: 'Bạn không có quyền truy cập trang quản trị.' });
        }
        next();
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
}

router.use(requireAuth, requireAdmin);

const MAX_LENGTH = 2000;

// Thoát các ký tự đặc biệt của LIKE (% _ \) để tìm kiếm đúng chữ người dùng gõ
function mauTimKiem(q) {
    return '%' + q.replace(/[\\%_]/g, ch => '\\' + ch) + '%';
}

function loi500(res, error) {
    console.log(error);
    res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
}

/* ---------- GET /api/admin/stats ---------- Thống kê toàn hệ thống */
router.get('/stats', async (req, res) => {
    try {
        const pool = await conn;
        const q = (text, params = []) => pool.query(text, params);

        const [tong, theoNgay, camXuc, nguoiDung, phanHoi] = await Promise.all([
            q(`
                SELECT
                    (SELECT COUNT(*)::int FROM users) AS users,
                    (SELECT COUNT(*)::int FROM users WHERE role = 'admin') AS admins,
                    (SELECT COUNT(*)::int FROM diary_entries) AS entries,
                    (SELECT COUNT(*)::int FROM diary_entries
                        WHERE entry_date >= (CURRENT_DATE - INTERVAL '6 days')) AS entries7,
                    (SELECT COUNT(DISTINCT user_id)::int FROM diary_entries
                        WHERE entry_date >= (CURRENT_DATE - INTERVAL '6 days')) AS active7,
                    (SELECT COUNT(*)::int FROM daily_moods) AS moods,
                    (SELECT COUNT(*)::int FROM chat_messages WHERE role = 'user') AS chats
            `),
            q(`
                SELECT TO_CHAR(entry_date, 'YYYY-MM-DD') AS date, COUNT(*)::int AS n
                FROM diary_entries
                WHERE entry_date >= (CURRENT_DATE - INTERVAL '6 days')
                GROUP BY entry_date
            `),
            q('SELECT mood AS mood, COUNT(*)::int AS n FROM daily_moods GROUP BY mood'),
            q(`
                SELECT u.id AS id, u.email AS email, u.display_name AS "displayName", COUNT(e.id)::int AS entries
                FROM users u
                JOIN diary_entries e ON e.user_id = u.id
                GROUP BY u.id, u.email, u.display_name
                ORDER BY COUNT(e.id) DESC
                LIMIT 5
            `),
            q(`
                SELECT
                    COALESCE(SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END), 0)::int AS open_,
                    COALESCE(SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END), 0)::int AS done_
                FROM feedback_threads
            `)
        ]);

        res.json({
            totals: tong.rows[0],
            perDay: theoNgay.rows,
            moods: camXuc.rows,
            topUsers: nguoiDung.rows,
            feedback: {
                open: phanHoi.rows[0].open_ || 0,
                done: phanHoi.rows[0].done_ || 0
            }
        });
    } catch (error) {
        loi500(res, error);
    }
});

/* ---------- GET /api/admin/feedback?status=open|done&q=... ---------- */
router.get('/feedback', async (req, res) => {
    try {
        const status = ['open', 'done'].includes(req.query.status) ? req.query.status : '';
        const q = String(req.query.q || '').trim().slice(0, 100);
        const like = mauTimKiem(q);

        const pool = await conn;
        const result = await pool.query(
            `
                SELECT
                    t.id AS id,
                    t.user_id AS "userId",
                    u.email AS email,
                    u.display_name AS "displayName",
                    t.status AS status,
                    TO_CHAR(t.updated_at, 'YYYY-MM-DD HH24:MI') AS "updatedAt",
                    lm.sender AS "lastSender",
                    LEFT(lm.content, 90) AS "lastContent"
                FROM feedback_threads t
                JOIN users u ON u.id = t.user_id
                LEFT JOIN LATERAL (
                    SELECT sender, content
                    FROM feedback_messages m
                    WHERE m.thread_id = t.id AND m.sender <> 'system'
                    ORDER BY m.id DESC
                    LIMIT 1
                ) lm ON true
                WHERE ($1 = '' OR t.status = $1)
                  AND ($2 = ''
                       OR u.email ILIKE $3 ESCAPE '\\'
                       OR u.display_name ILIKE $3 ESCAPE '\\'
                       OR EXISTS (SELECT 1 FROM feedback_messages m2
                                  WHERE m2.thread_id = t.id AND m2.content ILIKE $3 ESCAPE '\\'))
                ORDER BY t.updated_at DESC
            `,
            [status, q, like]
        );

        // Số liệu tổng hợp cho thanh thống kê phản hồi (không phụ thuộc bộ lọc)
        const c = await pool.query(`
            SELECT
                COUNT(*)::int AS total,
                COALESCE(SUM(CASE WHEN t.status = 'open' THEN 1 ELSE 0 END), 0)::int AS open_,
                COALESCE(SUM(CASE WHEN t.status = 'done' THEN 1 ELSE 0 END), 0)::int AS done_,
                COALESCE(SUM(CASE WHEN t.status = 'open' AND lm.sender = 'user' THEN 1 ELSE 0 END), 0)::int AS waiting
            FROM feedback_threads t
            LEFT JOIN LATERAL (
                SELECT sender FROM feedback_messages m
                WHERE m.thread_id = t.id AND m.sender <> 'system'
                ORDER BY m.id DESC
                LIMIT 1
            ) lm ON true
        `);
        const row = c.rows[0];

        res.json({
            threads: result.rows,
            counts: {
                total: row.total || 0,
                open: row.open_ || 0,
                done: row.done_ || 0,
                waiting: row.waiting || 0
            }
        });
    } catch (error) {
        loi500(res, error);
    }
});

async function layThread(pool, id) {
    const t = await pool.query(
        `
            SELECT t.id AS id, t.user_id AS "userId", t.status AS status,
                   u.email AS email, u.display_name AS "displayName"
            FROM feedback_threads t
            JOIN users u ON u.id = t.user_id
            WHERE t.id = $1
        `,
        [id]
    );
    const thread = t.rows[0];
    if (!thread) return null;

    const m = await pool.query(
        `
            SELECT id AS id, sender AS sender, content AS content,
                   TO_CHAR(created_at, 'YYYY-MM-DD HH24:MI') AS "createdAt"
            FROM feedback_messages
            WHERE thread_id = $1
            ORDER BY id ASC
        `,
        [id]
    );

    return { thread, messages: m.rows };
}

/* ---------- GET /api/admin/feedback/:id ---------- */
router.get('/feedback/:id', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (!id) return res.status(400).json({ message: 'Mã phản hồi không hợp lệ.' });

        const pool = await conn;
        const data = await layThread(pool, id);
        if (!data) return res.status(404).json({ message: 'Không tìm thấy phản hồi.' });

        res.json(data);
    } catch (error) {
        loi500(res, error);
    }
});

/* ---------- POST /api/admin/feedback/:id/reply ---------- Body: { message } */
router.post('/feedback/:id/reply', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const message = String(req.body.message || '').trim();

        if (!id) return res.status(400).json({ message: 'Mã phản hồi không hợp lệ.' });
        if (!message) return res.status(400).json({ message: 'Bạn chưa nhập nội dung trả lời.' });
        if (message.length > MAX_LENGTH) {
            return res.status(400).json({ message: `Nội dung tối đa ${MAX_LENGTH} ký tự.` });
        }

        const pool = await conn;
        const co = await pool.query(
            'SELECT id FROM feedback_threads WHERE id = $1',
            [id]
        );
        if (!co.rows[0]) return res.status(404).json({ message: 'Không tìm thấy phản hồi.' });

await pool.query(
            `
                INSERT INTO feedback_messages (thread_id, sender, content)
                VALUES ($1, 'admin', $2)
            `,
            [id, message]
        );

        await pool.query(
            `
                UPDATE feedback_threads
                SET updated_at = NOW()
                WHERE id = $1
            `,
            [id]
        );

        res.status(201).json(await layThread(pool, id));
    } catch (error) {
        loi500(res, error);
    }
});

/* ---------- PUT /api/admin/feedback/:id/status ---------- Body: { status: 'open' | 'done' } */
router.put('/feedback/:id/status', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const status = String(req.body.status || '');

        if (!id) return res.status(400).json({ message: 'Mã phản hồi không hợp lệ.' });
        if (!['open', 'done'].includes(status)) {
            return res.status(400).json({ message: 'Trạng thái không hợp lệ.' });
        }

        const pool = await conn;
        const r = await pool.query(
            'UPDATE feedback_threads SET status = $1 WHERE id = $2',
            [status, id]
        );

        if (!r.rowCount) return res.status(404).json({ message: 'Không tìm thấy phản hồi.' });

        res.json({ message: status === 'done' ? 'Đã đánh dấu là đã xử lý.' : 'Đã mở lại (chưa xử lý).', status });
    } catch (error) {
        loi500(res, error);
    }
});

/* ---------- GET /api/admin/users?q=... ---------- */
router.get('/users', async (req, res) => {
    try {
        const q = String(req.query.q || '').trim().slice(0, 100);
        const like = mauTimKiem(q);
        const pool = await conn;

        const result = await pool.query(
            `
                SELECT
                    u.id AS id, u.email AS email, u.display_name AS "displayName", u.role AS role,
                    (SELECT COUNT(*)::int FROM diary_entries e WHERE e.user_id = u.id) AS entries
                FROM users u
                WHERE $1 = '' OR u.email ILIKE $2 ESCAPE '\\' OR u.display_name ILIKE $2 ESCAPE '\\'
                ORDER BY u.id ASC
                LIMIT 200
            `,
            [q, like]
        );

        res.json({ users: result.rows });
    } catch (error) {
        loi500(res, error);
    }
});

/* ---------- PUT /api/admin/users/:id/role ---------- Body: { role: 'user' | 'admin' } */
router.put('/users/:id/role', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const role = String(req.body.role || '');

        if (!id) return res.status(400).json({ message: 'Mã người dùng không hợp lệ.' });
        if (!['user', 'admin'].includes(role)) {
            return res.status(400).json({ message: 'Vai trò không hợp lệ.' });
        }
        if (id === req.user.id) {
            return res.status(400).json({ message: 'Bạn không thể tự đổi vai trò của chính mình.' });
        }

        const pool = await conn;
        const r = await pool.query(
            'UPDATE users SET role = $1 WHERE id = $2',
            [role, id]
        );

        if (!r.rowCount) return res.status(404).json({ message: 'Không tìm thấy người dùng.' });

        res.json({ message: role === 'admin' ? 'Đã cấp quyền admin.' : 'Đã thu hồi quyền admin.', role });
    } catch (error) {
        loi500(res, error);
    }
});

export default router;