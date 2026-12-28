import express from 'express';
import { conn } from '../connect.js';
import { requireAuth } from './auth.js';

const router = express.Router();

// Phải đăng nhập, và chỉ thấy dữ liệu của chính mình
router.use(requireAuth);

/* ---------- GET /api/stats/moods ----------
   Trả về cảm xúc của từng ngày, kèm một đoạn trích từ bài nhật ký mới nhất của ngày đó:
   { entries: { "2026-11-16": { mood: "great", text: "..." }, ... } }
*/
router.get('/moods', async (req, res) => {
    try {
        const pool = await conn;

        const result = await pool.query(
            `
                SELECT
                    TO_CHAR(m.mood_date, 'YYYY-MM-DD') AS date,
                    m.mood AS mood,
                    d.text AS text
                FROM daily_moods m
                LEFT JOIN LATERAL (
                    SELECT LEFT(e.content, 300) AS text
                    FROM diary_entries e
                    WHERE e.user_id = m.user_id AND e.entry_date = m.mood_date
                    ORDER BY e.created_at DESC
                    LIMIT 1
                ) d ON true
                WHERE m.user_id = $1
                ORDER BY m.mood_date
            `,
            [req.user.id]
        );

        const entries = {};
        for (const row of result.rows) {
            entries[row.date] = { mood: row.mood, text: row.text || '' }; // gán mảng date là key
        }

        res.json({ entries });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- Tiện ích ngày ---------- */
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MOODS = ['great', 'happy', 'calm', 'tired', 'sad', 'angry'];

function ngayHopLe(s) {
    if (!DATE_REGEX.test(s)) return false;
    const d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function cong(s, n) {
    const d = new Date(s + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

/* ---------- GET /api/stats/week?start=YYYY-MM-DD ----------
   Dùng cho "Tuần của bạn" ở trang chủ. Trả về 7 ngày liên tiếp từ start:
   { days: [ { date, mood, entryCount }, ... ] }
   mood = null nếu ngày đó chưa chọn cảm xúc; entryCount = số bài nhật ký trong ngày.
*/
router.get('/week', async (req, res) => {
    try {
        const start = String(req.query.start || '');
        if (!ngayHopLe(start)) {
            return res.status(400).json({ message: 'Ngày bắt đầu không hợp lệ.' });
        }
        const end = cong(start, 6);
        const pool = await conn;

        // Truy vấn date và mood
        const moods = await pool.query(
            `
                SELECT TO_CHAR(mood_date, 'YYYY-MM-DD') AS date, mood AS mood
                FROM daily_moods
                WHERE user_id = $1 AND mood_date BETWEEN $2::date AND $3::date
            `,
            [req.user.id, start, end]
        );

        const counts = await pool.query(
            `
                SELECT TO_CHAR(entry_date, 'YYYY-MM-DD') AS date, COUNT(*)::int AS n
                FROM diary_entries
                WHERE user_id = $1 AND entry_date BETWEEN $2::date AND $3::date
                GROUP BY entry_date
            `,
            [req.user.id, start, end]
        );

        const moodByDate = Object.fromEntries(moods.rows.map(r => [r.date, r.mood]));
        const countByDate = Object.fromEntries(counts.rows.map(r => [r.date, r.n]));

        const days = [];
        for (let i = 0; i < 7; i++) {
            const date = cong(start, i);
            days.push({
                date,
                mood: moodByDate[date] || null,
                entryCount: countByDate[date] || 0
            });
        }

        res.json({ days });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- PUT /api/stats/mood ----------
   Chọn / đổi cảm xúc của một ngày (dùng cho "Hôm nay bạn thấy thế nào?").
   Body: { date: "YYYY-MM-DD", mood: "happy" }
*/
router.put('/mood', async (req, res) => {
    try {
        const date = String(req.body.date || '');
        const mood = String(req.body.mood || '');

        if (!ngayHopLe(date)) {
            return res.status(400).json({ message: 'Ngày không hợp lệ.' });
        }
        if (!MOODS.includes(mood)) {
            return res.status(400).json({ message: 'Cảm xúc không hợp lệ.' });
        }

        const pool = await conn;
        const updated = await pool.query(
            `
                UPDATE daily_moods
                SET mood = $3
                WHERE user_id = $1 AND mood_date = $2::date
            `,
            [req.user.id, date, mood]
        );

        if (updated.rowCount === 0) {
            await pool.query(
                `
                    INSERT INTO daily_moods (user_id, mood_date, mood)
                    VALUES ($1, $2::date, $3)
                `,
                [req.user.id, date, mood]
            );
        }

        res.json({ message: 'Đã lưu cảm xúc.', date, mood });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;