import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import sql from 'mssql';
import { conn } from '../connect.js';

const router = express.Router();

// Chuỗi bí mật để ký token. Khi làm thật hãy đổi thành chuỗi dài, khó đoán.
const JWT_SECRET = process.env.JWT_SECRET || 'baka-doi-chuoi-bi-mat-nay';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function taoToken(user) {
    return jwt.sign({ id: user.Id, email: user.Email }, JWT_SECRET, {
        expiresIn: '7d'
    });
}

function thongTinNguoiDung(user) {
    return {
        id: user.Id,
        email: user.Email,
        displayName: user.Display_Name
    };
}

/* ---------- Middleware: kiểm tra đã đăng nhập chưa ---------- */
export function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;

    if (!token) {
        return res.status(401).json({ message: 'Bạn chưa đăng nhập.' });
    }

    try {
        req.user = jwt.verify(token, JWT_SECRET); // { id, email }
        next();
    } catch (err) {
        return res.status(401).json({ message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
    }
}

/* ---------- POST /api/auth/register ---------- */
router.post('/register', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        const password = String(req.body.password || '');
        const displayName = String(req.body.displayName || '').trim();

        if (!EMAIL_REGEX.test(email) || email.length > 255) {
            return res.status(400).json({ message: 'Email không hợp lệ.' });
        }
        if (password.length < 6 || password.length > 72) {
            return res.status(400).json({ message: 'Mật khẩu phải từ 6 đến 72 ký tự.' });
        }
        if (displayName.length > 100) {
            return res.status(400).json({ message: 'Tên hiển thị tối đa 100 ký tự.' });
        }

        const matKhauMaHoa = await bcrypt.hash(password, 10);
        const pool = await conn;

        const result = await pool.request()
            .input('email', sql.VarChar(255), email)
            .input('password', sql.VarChar(100), matKhauMaHoa)
            .input('displayName', sql.NVarChar(100), displayName || null)
            .query(`
                INSERT INTO Users (Email, Password, Display_Name)
                OUTPUT INSERTED.Id, INSERTED.Email, INSERTED.Display_Name
                VALUES (@email, @password, @displayName)
            `);

        const user = result.recordset[0];

        res.status(201).json({
            message: 'Đăng ký thành công!',
            token: taoToken(user),
            user: thongTinNguoiDung(user)
        });

    } catch (error) {
        // 2627 / 2601 = trùng email (vi phạm UNIQUE)
        if (error.number === 2627 || error.number === 2601) {
            return res.status(409).json({ message: 'Email này đã được đăng ký.' });
        }
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- POST /api/auth/login ---------- */
router.post('/login', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        const password = String(req.body.password || '');

        if (!email || !password) {
            return res.status(400).json({ message: 'Vui lòng nhập email và mật khẩu.' });
        }

        const pool = await conn;

        const result = await pool.request()
            .input('email', sql.VarChar(255), email)
            .query(`
                SELECT Id, Email, Password, Display_Name
                FROM Users
                WHERE Email = @email
            `);

        const user = result.recordset[0];

        if (!user) {
            return res.status(401).json({ message: 'Email hoặc mật khẩu không đúng.' });
        }

        let dung = false;
        const daMaHoa = /^\$2[aby]\$/.test(user.Password);

        if (daMaHoa) {
            dung = await bcrypt.compare(password, user.Password);
        } else {
            // Tài khoản mẫu demo@baka.vn đang lưu mật khẩu thô '123456'.
            // Nếu đúng thì tự đổi sang dạng mã hóa.
            dung = password === user.Password;
            if (dung) {
                const maHoaMoi = await bcrypt.hash(password, 10);
                await pool.request()
                    .input('id', sql.Int, user.Id)
                    .input('password', sql.VarChar(100), maHoaMoi)
                    .query('UPDATE Users SET Password = @password WHERE Id = @id');
            }
        }

        if (!dung) {
            return res.status(401).json({ message: 'Email hoặc mật khẩu không đúng.' });
        }

        res.json({
            message: 'Đăng nhập thành công!',
            token: taoToken(user),
            user: thongTinNguoiDung(user)
        });

    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- GET /api/auth/me ---------- */
router.get('/me', requireAuth, async (req, res) => {
    try {
        const pool = await conn;

        const result = await pool.request()
            .input('id', sql.Int, req.user.id)
            .query('SELECT Id, Email, Display_Name, Role FROM Users WHERE Id = @id');

        const user = result.recordset[0];

        if (!user) {
            return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
        }

        res.json({ user: thongTinNguoiDung(user), role: user.Role });

    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;