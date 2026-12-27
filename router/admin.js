import express from 'express';
import sql from 'mssql';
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
        const r = await pool.request()
            .input('id', sql.Int, req.user.id)
            .query('SELECT Role FROM Users WHERE Id = @id');

        if (!r.recordset[0] || r.recordset[0].Role !== 'admin') {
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

// Thoát các ký tự đặc biệt của LIKE (% _ [ \) để tìm kiếm đúng chữ người dùng gõ
function mauTimKiem(q) {
    return '%' + q.replace(/[\\%_\[]/g, ch => '\\' + ch) + '%';
}

function loi500(res, error) {
    console.log(error);
    res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
}

/* ---------- GET /api/admin/stats ---------- Thống kê toàn hệ thống */
router.get('/stats', async (req, res) => {
    try {
        const pool = await conn;
        const q = text => pool.request().query(text);

        const [tong, theoNgay, camXuc, nguoiDung, phanHoi] = await Promise.all([
            q(`
                SELECT
                    (SELECT COUNT(*) FROM Users) AS users,
                    (SELECT COUNT(*) FROM Users WHERE Role = 'admin') AS admins,
                    (SELECT COUNT(*) FROM Diary_Entries) AS entries,
                    (SELECT COUNT(*) FROM Diary_Entries
                        WHERE Entry_Date >= DATEADD(day, -6, CAST(GETDATE() AS date))) AS entries7,
                    (SELECT COUNT(DISTINCT User_Id) FROM Diary_Entries
                        WHERE Entry_Date >= DATEADD(day, -6, CAST(GETDATE() AS date))) AS active7,
                    (SELECT COUNT(*) FROM Daily_Moods) AS moods,
                    (SELECT COUNT(*) FROM Chat_Messages WHERE Role = 'user') AS chats
            `),
            q(`
                SELECT CONVERT(varchar(10), Entry_Date, 23) AS date, COUNT(*) AS n
                FROM Diary_Entries
                WHERE Entry_Date >= DATEADD(day, -6, CAST(GETDATE() AS date))
                GROUP BY Entry_Date
            `),
            q('SELECT Mood AS mood, COUNT(*) AS n FROM Daily_Moods GROUP BY Mood'),
            q(`
                SELECT TOP 5 u.Id AS id, u.Email AS email, u.Display_Name AS displayName, COUNT(e.Id) AS entries
                FROM Users u
                JOIN Diary_Entries e ON e.User_Id = u.Id
                GROUP BY u.Id, u.Email, u.Display_Name
                ORDER BY COUNT(e.Id) DESC
            `),
            q(`
                SELECT
                    SUM(CASE WHEN Status = 'open' THEN 1 ELSE 0 END) AS open_,
                    SUM(CASE WHEN Status = 'done' THEN 1 ELSE 0 END) AS done_
                FROM Feedback_Threads
            `)
        ]);

        res.json({
            totals: tong.recordset[0],
            perDay: theoNgay.recordset,
            moods: camXuc.recordset,
            topUsers: nguoiDung.recordset,
            feedback: {
                open: phanHoi.recordset[0].open_ || 0,
                done: phanHoi.recordset[0].done_ || 0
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

        const pool = await conn;
        const result = await pool.request()
            .input('status', sql.NVarChar(10), status)
            .input('q', sql.NVarChar(100), q)
            .input('like', sql.NVarChar(210), mauTimKiem(q))
            .query(`
                SELECT
                    t.Id AS id,
                    t.User_Id AS userId,
                    u.Email AS email,
                    u.Display_Name AS displayName,
                    t.Status AS status,
                    CONVERT(varchar(16), t.Updated_At, 120) AS updatedAt,
                    lm.Sender AS lastSender,
                    LEFT(lm.Content, 90) AS lastContent
                FROM Feedback_Threads t
                JOIN Users u ON u.Id = t.User_Id
                OUTER APPLY (
                    SELECT TOP 1 Sender, Content
                    FROM Feedback_Messages m
                    WHERE m.Thread_Id = t.Id AND m.Sender <> 'system'
                    ORDER BY m.Id DESC
                ) lm
                WHERE (@status = '' OR t.Status = @status)
                  AND (@q = ''
                       OR u.Email LIKE @like ESCAPE '\\'
                       OR u.Display_Name LIKE @like ESCAPE '\\'
                       OR EXISTS (SELECT 1 FROM Feedback_Messages m2
                                  WHERE m2.Thread_Id = t.Id AND m2.Content LIKE @like ESCAPE '\\'))
                ORDER BY t.Updated_At DESC
            `);

        // Số liệu tổng hợp cho thanh thống kê phản hồi (không phụ thuộc bộ lọc)
        const c = await pool.request().query(`
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN t.Status = 'open' THEN 1 ELSE 0 END) AS open_,
                SUM(CASE WHEN t.Status = 'done' THEN 1 ELSE 0 END) AS done_,
                SUM(CASE WHEN t.Status = 'open' AND lm.Sender = 'user' THEN 1 ELSE 0 END) AS waiting
            FROM Feedback_Threads t
            OUTER APPLY (
                SELECT TOP 1 Sender FROM Feedback_Messages m
                WHERE m.Thread_Id = t.Id AND m.Sender <> 'system'
                ORDER BY m.Id DESC
            ) lm
        `);
        const row = c.recordset[0];

        res.json({
            threads: result.recordset,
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
    const t = await pool.request()
        .input('id', sql.Int, id)
        .query(`
            SELECT t.Id AS id, t.User_Id AS userId, t.Status AS status,
                   u.Email AS email, u.Display_Name AS displayName
            FROM Feedback_Threads t
            JOIN Users u ON u.Id = t.User_Id
            WHERE t.Id = @id
        `);
    const thread = t.recordset[0];
    if (!thread) return null;

    const m = await pool.request()
        .input('id', sql.Int, id)
        .query(`
            SELECT Id AS id, Sender AS sender, Content AS content,
                   CONVERT(varchar(16), Created_At, 120) AS createdAt
            FROM Feedback_Messages
            WHERE Thread_Id = @id
            ORDER BY Id ASC
        `);

    return { thread, messages: m.recordset };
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
        const co = await pool.request().input('id', sql.Int, id)
            .query('SELECT Id FROM Feedback_Threads WHERE Id = @id');
        if (!co.recordset[0]) return res.status(404).json({ message: 'Không tìm thấy phản hồi.' });

        await pool.request()
            .input('id', sql.Int, id)
            .input('content', sql.NVarChar(sql.MAX), message)
            .query(`
                INSERT INTO Feedback_Messages (Thread_Id, Sender, Content) VALUES (@id, 'admin', @content);
                UPDATE Feedback_Threads SET Updated_At = SYSDATETIME() WHERE Id = @id;
            `);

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
        const r = await pool.request()
            .input('id', sql.Int, id)
            .input('status', sql.NVarChar(10), status)
            .query('UPDATE Feedback_Threads SET Status = @status WHERE Id = @id');

        if (!r.rowsAffected[0]) return res.status(404).json({ message: 'Không tìm thấy phản hồi.' });

        res.json({ message: status === 'done' ? 'Đã đánh dấu là đã xử lý.' : 'Đã mở lại (chưa xử lý).', status });
    } catch (error) {
        loi500(res, error);
    }
});

/* ---------- GET /api/admin/users?q=... ---------- */
router.get('/users', async (req, res) => {
    try {
        const q = String(req.query.q || '').trim().slice(0, 100);
        const pool = await conn;

        const result = await pool.request()
            .input('q', sql.NVarChar(100), q)
            .input('like', sql.NVarChar(210), mauTimKiem(q))
            .query(`
                SELECT TOP 200
                    u.Id AS id, u.Email AS email, u.Display_Name AS displayName, u.Role AS role,
                    (SELECT COUNT(*) FROM Diary_Entries e WHERE e.User_Id = u.Id) AS entries
                FROM Users u
                WHERE @q = '' OR u.Email LIKE @like ESCAPE '\\' OR u.Display_Name LIKE @like ESCAPE '\\'
                ORDER BY u.Id ASC
            `);

        res.json({ users: result.recordset });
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
        const r = await pool.request()
            .input('id', sql.Int, id)
            .input('role', sql.NVarChar(10), role)
            .query('UPDATE Users SET Role = @role WHERE Id = @id');

        if (!r.rowsAffected[0]) return res.status(404).json({ message: 'Không tìm thấy người dùng.' });

        res.json({ message: role === 'admin' ? 'Đã cấp quyền admin.' : 'Đã thu hồi quyền admin.', role });
    } catch (error) {
        loi500(res, error);
    }
});

export default router;