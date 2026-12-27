import express from 'express';
import sql from 'mssql';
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

        const result = await pool.request()
            .input('userId', sql.Int, req.user.id)// truyền dữ liệu vào câu lệnh sql 
            .query(`
                SELECT
                    CONVERT(varchar(10), m.Mood_Date, 23) AS date,
                    m.Mood AS mood,
                    d.Content AS text
                FROM Daily_Moods m
                OUTER APPLY (
                    SELECT TOP 1 LEFT(e.Content, 300) AS Content
                    FROM Diary_Entries e
                    WHERE e.User_Id = m.User_Id AND e.Entry_Date = m.Mood_Date
                    ORDER BY e.Created_At DESC
                ) d
                WHERE m.User_Id = @userId
                ORDER BY m.Mood_Date
            `);

        const entries = {};
        for (const row of result.recordset) {
            entries[row.date] = { mood: row.mood, text: row.text || '' };// gán mảng date là key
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
// truy vẫn  date va mood 
        const moods = await pool.request()
            .input('userId', sql.Int, req.user.id)
            .input('start', sql.VarChar(10), start)
            .input('end', sql.VarChar(10), end)
            .query(`
                SELECT CONVERT(varchar(10), Mood_Date, 23) AS date, Mood AS mood
                FROM Daily_Moods
                WHERE User_Id = @userId AND Mood_Date BETWEEN @start AND @end
            `);

        const counts = await pool.request()
            .input('userId', sql.Int, req.user.id)
            .input('start', sql.VarChar(10), start)
            .input('end', sql.VarChar(10), end)
            .query(`
                SELECT CONVERT(varchar(10), Entry_Date, 23) AS date, COUNT(*) AS n
                FROM Diary_Entries
                WHERE User_Id = @userId AND Entry_Date BETWEEN @start AND @end
                GROUP BY Entry_Date
            `);

        const moodByDate = Object.fromEntries(moods.recordset.map(r => [r.date, r.mood]));
        const countByDate = Object.fromEntries(counts.recordset.map(r => [r.date, r.n]));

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
        await pool.request()
            .input('userId', sql.Int, req.user.id)
            .input('date', sql.VarChar(10), date)
            .input('mood', sql.VarChar(20), mood)
            .query(`
                UPDATE Daily_Moods SET Mood = @mood
                WHERE User_Id = @userId AND Mood_Date = @date;

                IF @@ROWCOUNT = 0
                    INSERT INTO Daily_Moods (User_Id, Mood_Date, Mood)
                    VALUES (@userId, @date, @mood);
            `);

        res.json({ message: 'Đã lưu cảm xúc.', date, mood });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;