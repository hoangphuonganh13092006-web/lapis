import express from 'express';
import sql from 'mssql';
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

// Lấy bài nhật ký kèm cảm xúc của ngày đó (JOIN với Daily_Moods)
const SELECT_ENTRIES = `
    SELECT
        e.Id AS id,
        e.Title AS title,
        e.Content AS content,
        CONVERT(varchar(10), e.Entry_Date, 23) AS entryDate,
        CONVERT(varchar(10), e.Created_At, 103) + ' ' + CONVERT(varchar(5), e.Created_At, 108) AS displayDate,
        CASE WHEN e.Updated_At IS NULL THEN NULL
             ELSE CONVERT(varchar(10), e.Updated_At, 103) + ' ' + CONVERT(varchar(5), e.Updated_At, 108)
        END AS lastEdited,
        m.Mood AS mood
    FROM Diary_Entries e
    LEFT JOIN Daily_Moods m
        ON m.User_Id = e.User_Id AND m.Mood_Date = e.Entry_Date
    WHERE e.User_Id = @userId
`;

// Mỗi người chỉ có 1 cảm xúc / ngày: có rồi thì cập nhật, chưa có thì thêm
async function luuCamXuc(pool, userId, date, mood) {
    await pool.request()
        .input('userId', sql.Int, userId)
        .input('date', sql.VarChar(10), date)
        .input('mood', sql.VarChar(20), mood)
        .query(`
            UPDATE Daily_Moods SET Mood = @mood
            WHERE User_Id = @userId AND Mood_Date = @date;

            IF @@ROWCOUNT = 0
                INSERT INTO Daily_Moods (User_Id, Mood_Date, Mood)
                VALUES (@userId, @date, @mood);
        `);
}

async function layMotBai(pool, userId, id) {
    const result = await pool.request()
        .input('userId', sql.Int, userId)
        .input('id', sql.Int, id)
        .query(SELECT_ENTRIES + ' AND e.Id = @id');
    return result.recordset[0];
}

/* ---------- GET /api/diary?search=...&date=YYYY-MM-DD ---------- */
router.get('/', async (req, res) => {
    try {
        const search = String(req.query.search || '').trim().slice(0, 200)
            .replace(/[%_\[]/g, '[$&]'); // chặn ký tự đặc biệt của LIKE
        const date = ngayHopLe(String(req.query.date || '')) ? String(req.query.date) : null;

        const pool = await conn;
        const result = await pool.request()
            .input('userId', sql.Int, req.user.id)
            .input('search', sql.NVarChar(300), search)
            .input('limit', sql.Int, Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 500))
            .input('date', sql.VarChar(10), date)
            .query(`
                ${SELECT_ENTRIES}
                AND (@search = '' OR e.Title LIKE '%' + @search + '%'
                                  OR e.Content LIKE '%' + @search + '%')
                AND (@date IS NULL OR e.Entry_Date = @date)
                ORDER BY e.Entry_Date DESC, e.Created_At DESC
                OFFSET 0 ROWS FETCH NEXT @limit ROWS ONLY
            `);

        res.json({ entries: result.recordset });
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

        const inserted = await pool.request()
            .input('userId', sql.Int, req.user.id)
            .input('entryDate', sql.VarChar(10), entryDate)
            .input('title', sql.NVarChar(255), title)
            .input('content', sql.NVarChar(sql.MAX), content)
            .query(`
                INSERT INTO Diary_Entries (User_Id, Entry_Date, Title, Content)
                OUTPUT INSERTED.Id AS id,
                       CONVERT(varchar(10), INSERTED.Entry_Date, 23) AS entryDate
                VALUES (@userId, ISNULL(@entryDate, CAST(SYSDATETIME() AS DATE)), @title, @content)
            `);

        const { id, entryDate: ngay } = inserted.recordset[0];
        await luuCamXuc(pool, req.user.id, ngay, mood);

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

        const updated = await pool.request()
            .input('id', sql.Int, id)
            .input('userId', sql.Int, req.user.id)
            .input('title', sql.NVarChar(255), title)
            .input('content', sql.NVarChar(sql.MAX), content)
            .query(`
                UPDATE Diary_Entries
                SET Title = @title, Content = @content, Updated_At = SYSDATETIME()
                OUTPUT CONVERT(varchar(10), INSERTED.Entry_Date, 23) AS entryDate
                WHERE Id = @id AND User_Id = @userId
            `);

        if (updated.recordset.length === 0) {
            return res.status(404).json({ message: 'Không tìm thấy bài nhật ký.' });
        }

        await luuCamXuc(pool, req.user.id, updated.recordset[0].entryDate, mood);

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
        const result = await pool.request()
            .input('id', sql.Int, id)
            .input('userId', sql.Int, req.user.id)
            .query('DELETE FROM Diary_Entries WHERE Id = @id AND User_Id = @userId');

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({ message: 'Không tìm thấy bài nhật ký.' });
        }

        res.json({ message: 'Đã xóa nhật kí.' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;