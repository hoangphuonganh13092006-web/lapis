import express from 'express';
import bcrypt from 'bcryptjs';
import sql from 'mssql';
import { conn } from '../connect.js';
import { requireAuth } from './auth.js';

const router = express.Router();

// Phải đăng nhập, và chỉ sửa được tài khoản của chính mình (lấy id từ token)
router.use(requireAuth);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function thongTinNguoiDung(row) {
    return {
        id: row.Id,
        email: row.Email,
        displayName: row.Display_Name
    };
}

// Mật khẩu đúng không? Hỗ trợ cả mật khẩu đã mã hóa và tài khoản mẫu còn lưu mật khẩu thô
async function kiemTraMatKhau(daLuu, nhapVao) {
    if (/^\$2[aby]\$/.test(daLuu)) {
        return bcrypt.compare(nhapVao, daLuu);
    }
    return nhapVao === daLuu;
}

async function layNguoiDung(pool, id) {
    const result = await pool.request()
        .input('id', sql.Int, id)
        .query('SELECT Id, Email, Password, Display_Name FROM Users WHERE Id = @id');
    return result.recordset[0];
}

// Lưu ý: sai mật khẩu trả về 400 (không phải 401), vì 401 làm trang tự đăng xuất.

/* ---------- PUT /api/account/name ---------- */
router.put('/name', async (req, res) => {
    try {
        const displayName = String(req.body.displayName || '').trim();

        if (displayName.length < 2) {
            return res.status(400).json({ message: 'Tên phải có ít nhất 2 ký tự!' });
        }
        if (displayName.length > 100) {
            return res.status(400).json({ message: 'Tên hiển thị tối đa 100 ký tự.' });
        }

        const pool = await conn;
        const result = await pool.request()
            .input('id', sql.Int, req.user.id)
            .input('name', sql.NVarChar(100), displayName)
            .query(`
                UPDATE Users SET Display_Name = @name
                OUTPUT INSERTED.Id, INSERTED.Email, INSERTED.Display_Name
                WHERE Id = @id
            `);

        const user = result.recordset[0];
        if (!user) {
            return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
        }

        res.json({ message: 'Đổi tên thành công 🌷', user: thongTinNguoiDung(user) });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- PUT /api/account/email ---------- */
router.put('/email', async (req, res) => {
    try {
        const newEmail = String(req.body.newEmail || '').trim().toLowerCase();
        const password = String(req.body.password || '');

        if (!EMAIL_REGEX.test(newEmail) || newEmail.length > 255) {
            return res.status(400).json({ message: 'Email không hợp lệ.' });
        }

        const pool = await conn;
        const current = await layNguoiDung(pool, req.user.id);
        if (!current) {
            return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
        }

        if (!(await kiemTraMatKhau(current.Password, password))) {
            return res.status(400).json({ message: 'Mật khẩu xác nhận không đúng!' });
        }
        if (newEmail === current.Email.toLowerCase()) {
            return res.status(400).json({ message: 'Email mới phải khác email hiện tại!' });
        }

        const result = await pool.request()
            .input('id', sql.Int, req.user.id)
            .input('email', sql.VarChar(255), newEmail)
            .query(`
                UPDATE Users SET Email = @email
                OUTPUT INSERTED.Id, INSERTED.Email, INSERTED.Display_Name
                WHERE Id = @id
            `);

        res.json({ message: 'Đổi email thành công 📧', user: thongTinNguoiDung(result.recordset[0]) });
    } catch (error) {
        // 2627 / 2601 = trùng email (vi phạm UNIQUE)
        if (error.number === 2627 || error.number === 2601) {
            return res.status(409).json({ message: 'Email này đã được sử dụng!' });
        }
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- PUT /api/account/password ---------- */
router.put('/password', async (req, res) => {
    try {
        const oldPassword = String(req.body.oldPassword || '');
        const newPassword = String(req.body.newPassword || '');

        if (newPassword.length < 6 || newPassword.length > 72) {
            return res.status(400).json({ message: 'Mật khẩu mới phải từ 6 đến 72 ký tự!' });
        }

        const pool = await conn;
        const current = await layNguoiDung(pool, req.user.id);
        if (!current) {
            return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
        }

        if (!(await kiemTraMatKhau(current.Password, oldPassword))) {
            return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng!' });
        }
        if (newPassword === oldPassword) {
            return res.status(400).json({ message: 'Mật khẩu mới phải khác mật khẩu cũ!' });
        }

        const hash = await bcrypt.hash(newPassword, 10);
        await pool.request()
            .input('id', sql.Int, req.user.id)
            .input('password', sql.VarChar(100), hash)
            .query('UPDATE Users SET Password = @password WHERE Id = @id');

        res.json({ message: 'Đổi mật khẩu thành công 🔐' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- GET /api/account ----------
   Thông tin đầy đủ của tài khoản đang đăng nhập, kèm ảnh đại diện.
*/
router.get('/', async (req, res) => {
    try {
        const pool = await conn;
        const result = await pool.request()
            .input('id', sql.Int, req.user.id)
            .query('SELECT Id, Email, Display_Name, Avatar FROM Users WHERE Id = @id');

        const row = result.recordset[0];
        if (!row) {
            return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
        }

        res.json({ user: thongTinNguoiDung(row), avatar: row.Avatar || '' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- PUT /api/account/avatar ----------
   Body: { avatar: "data:image/jpeg;base64,..." }  (ảnh đã được thu nhỏ ở trình duyệt)
*/
const AVATAR_REGEX = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const AVATAR_MAX_LENGTH = 200000; // khoảng 150KB ảnh

router.put('/avatar', async (req, res) => {
    try {
        const avatar = String(req.body.avatar || '');

        // Chỉ nhận ảnh jpeg / png / webp (không nhận svg để tránh chèn mã độc)
        if (!AVATAR_REGEX.test(avatar)) {
            return res.status(400).json({ message: 'Ảnh không hợp lệ!' });
        }
        if (avatar.length > AVATAR_MAX_LENGTH) {
            return res.status(400).json({ message: 'Ảnh quá lớn, hãy chọn ảnh nhỏ hơn!' });
        }

        const pool = await conn;
        await pool.request()
            .input('id', sql.Int, req.user.id)
            .input('avatar', sql.NVarChar(sql.MAX), avatar)
            .query('UPDATE Users SET Avatar = @avatar WHERE Id = @id');

        res.json({ message: 'Đổi ảnh đại diện thành công 🌸' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;