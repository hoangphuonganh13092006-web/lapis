import express from 'express';
import { conn } from '../connect.js';
import { requireAuth } from './auth.js';

const router = express.Router();

// Mọi API nhật ký đều phải đăng nhập. Người dùng chỉ thấy dữ liệu của chính mình.
router.use(requireAuth);

const MOODS = ['great', 'happy', 'calm', 'tired', 'sad', 'angry'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function ngayHopLe(s) {
    if (!DATE_REGEX.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

// Lấy bài nhật ký kèm cảm xúc của ngày đó (LEFT JOIN với daily_moods)
const SELECT_ENTRIES = `
    SELECT
        e.id AS id,
        e.title AS title,
        e.content AS content,
        TO_CHAR(e.entry_date, 'YYYY-MM-DD') AS "entryDate",
        TO_CHAR(e.created_at, 'DD/MM/YYYY HH24:MI') AS "displayDate",
        CASE WHEN e.updated_at IS NULL THEN NULL
             ELSE TO_CHAR(e.updated_at, 'DD/MM/YYYY HH24:MI')
        END AS "lastEdited",
        COALESCE(e.mood, m.mood) AS mood   -- mỗi bài giữ cảm xúc riêng; bài cũ chưa có thì lấy cảm xúc của ngày
    FROM diary_entries e
    LEFT JOIN daily_moods m
        ON m.user_id = e.user_id AND m.mood_date = e.entry_date
    WHERE e.user_id = $1
`;

// Cảm xúc của ngày (dùng cho Thống kê) = cảm xúc của bài viết CUỐI CÙNG trong ngày đó.
// Các bài trước đó vẫn giữ nguyên cảm xúc riêng trong diary_entries.mood.
async function capNhatCamXucNgay(pool, userId, date) {
    const r = await pool.query(
        `
            SELECT mood FROM diary_entries
            WHERE user_id = $1 AND entry_date = $2::date AND mood IS NOT NULL
            ORDER BY created_at DESC, id DESC
            LIMIT 1
        `,
        [userId, date]
    );
    if (r.rows.length > 0) {
        await luuCamXuc(pool, userId, date, r.rows[0].mood);
    }
}

// Mỗi người chỉ có 1 cảm xúc / ngày: có rồi thì cập nhật, chưa có thì thêm
async function luuCamXuc(pool, userId, date, mood) {
    const updated = await pool.query(
        `
            UPDATE daily_moods
            SET mood = $3
            WHERE user_id = $1 AND mood_date = $2::date
        `,
        [userId, date, mood]
    );

    if (updated.rowCount === 0) {
        await pool.query(
            `
                INSERT INTO daily_moods (user_id, mood_date, mood)
                VALUES ($1, $2::date, $3)
            `,
            [userId, date, mood]
        );
    }
}

async function layMotBai(pool, userId, id) {
    const result = await pool.query(
        SELECT_ENTRIES + ' AND e.id = $2',
        [userId, id]
    );
    return result.rows[0];
}

function escapeLike(str) {
    return str.replace(/[\\%_]/g, ch => '\\' + ch);
}

/* ---------- GET /api/diary?search=...&date=YYYY-MM-DD ---------- */
router.get('/', async (req, res) => {
    try {
        const rawSearch = String(req.query.search || '').trim().slice(0, 200);
        const searchPattern = rawSearch ? '%' + escapeLike(rawSearch) + '%' : null;
        const date = ngayHopLe(String(req.query.date || '')) ? String(req.query.date) : null;
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 500);

        const pool = await conn;
        const result = await pool.query(
            `
                ${SELECT_ENTRIES}
                AND ($2::text IS NULL OR e.title ILIKE $2 ESCAPE '\\'
                                     OR e.content ILIKE $2 ESCAPE '\\')
                AND ($3::date IS NULL OR e.entry_date = $3::date)
                ORDER BY e.entry_date DESC, e.created_at DESC
                LIMIT $4
            `,
            [req.user.id, searchPattern, date, limit]
        );

        res.json({ entries: result.rows });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- POST /api/diary ---------- */
router.post('/', async (req, res) => {
    try {
        const title = String(req.body.title || '').trim();
        const content = String(req.body.content || '').trim();
        const mood = String(req.body.mood || '');
        const entryDate = ngayHopLe(String(req.body.entryDate || ''))
            ? String(req.body.entryDate) : null;

        if (!title || !content) {
            return res.status(400).json({ message: 'Vui lòng nhập đầy đủ tiêu đề và nội dung!' });
        }
        if (title.length > 255) {
            return res.status(400).json({ message: 'Tiêu đề tối đa 255 ký tự.' });
        }
        if (!MOODS.includes(mood)) {
            return res.status(400).json({ message: 'Cảm xúc không hợp lệ.' });
        }

        const pool = await conn;

        const inserted = await pool.query(
            `
                INSERT INTO diary_entries (user_id, entry_date, title, content, mood)
                VALUES ($1, COALESCE($2::date, CURRENT_DATE), $3, $4, $5)
                RETURNING id, TO_CHAR(entry_date, 'YYYY-MM-DD') AS "entryDate"
            `,
            [req.user.id, entryDate, title, content, mood]
        );

        const { id, entryDate: ngay } = inserted.rows[0];
        await capNhatCamXucNgay(pool, req.user.id, ngay);

        const entry = await layMotBai(pool, req.user.id, id);
        res.status(201).json({ message: 'Đã lưu nhật kí mới!', entry });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- PUT /api/diary/:id ---------- */
router.put('/:id', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const title = String(req.body.title || '').trim();
        const content = String(req.body.content || '').trim();
        const mood = String(req.body.mood || '');

        if (isNaN(id)) {
            return res.status(400).json({ message: 'Mã bài viết không hợp lệ.' });
        }
        if (!title || !content) {
            return res.status(400).json({ message: 'Vui lòng nhập đầy đủ tiêu đề và nội dung!' });
        }
        if (title.length > 255) {
            return res.status(400).json({ message: 'Tiêu đề tối đa 255 ký tự.' });
        }
        if (!MOODS.includes(mood)) {
            return res.status(400).json({ message: 'Cảm xúc không hợp lệ.' });
        }

        const pool = await conn;

        const updated = await pool.query(
            `
                UPDATE diary_entries
                SET title = $3, content = $4, mood = $5, updated_at = NOW()
                WHERE id = $1 AND user_id = $2
                RETURNING TO_CHAR(entry_date, 'YYYY-MM-DD') AS "entryDate"
            `,
            [id, req.user.id, title, content, mood]
        );

        if (updated.rows.length === 0) {
            return res.status(404).json({ message: 'Không tìm thấy bài nhật ký.' });
        }

        await capNhatCamXucNgay(pool, req.user.id, updated.rows[0].entryDate);

        const entry = await layMotBai(pool, req.user.id, id);
        res.json({ message: 'Đã cập nhật nhật kí!', entry });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- DELETE /api/diary/:id ---------- */
router.delete('/:id', async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        if (isNaN(id)) {
            return res.status(400).json({ message: 'Mã bài viết không hợp lệ.' });
        }

        const pool = await conn;
        const result = await pool.query(
            `
                DELETE FROM diary_entries
                WHERE id = $1 AND user_id = $2
                RETURNING TO_CHAR(entry_date, 'YYYY-MM-DD') AS "entryDate"
            `,
            [id, req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ message: 'Không tìm thấy bài nhật ký.' });
        }

        // Xóa bài cuối ngày thì cảm xúc của ngày quay về bài còn lại gần nhất
        await capNhatCamXucNgay(pool, req.user.id, result.rows[0].entryDate);

        res.json({ message: 'Đã xóa nhật kí.' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;