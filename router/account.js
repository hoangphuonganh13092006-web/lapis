import express from 'express';
import bcrypt from 'bcryptjs';
import { conn } from '../connect.js';
import { requireAuth } from './auth.js';

const router = express.Router();

// Phải đăng nhập, và chỉ sửa được tài khoản của chính mình (lấy id từ token)
router.use(requireAuth);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function thongTinNguoiDung(row) {
    return {
        id: row.id,
        email: row.email,
        displayName: row.display_name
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
    const result = await pool.query(
        'SELECT id, email, password, display_name FROM users WHERE id = $1',
        [id]
    );
    return result.rows[0];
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
        const result = await pool.query(
            `UPDATE users
             SET display_name = $1
             WHERE id = $2
             RETURNING id, email, display_name`,
            [displayName, req.user.id]
        );

        const user = result.rows[0];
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

        if (!(await kiemTraMatKhau(current.password, password))) {
            return res.status(400).json({ message: 'Mật khẩu xác nhận không đúng!' });
        }
        if (newEmail === current.email.toLowerCase()) {
            return res.status(400).json({ message: 'Email mới phải khác email hiện tại!' });
        }

        const result = await pool.query(
            `UPDATE users
             SET email = $1
             WHERE id = $2
             RETURNING id, email, display_name`,
            [newEmail, req.user.id]
        );

        res.json({ message: 'Đổi email thành công 📧', user: thongTinNguoiDung(result.rows[0]) });
    } catch (error) {
        // 23505 = trùng email (vi phạm UNIQUE trong PostgreSQL)
        if (error.code === '23505') {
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

        if (!(await kiemTraMatKhau(current.password, oldPassword))) {
            return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng!' });
        }
        if (newPassword === oldPassword) {
            return res.status(400).json({ message: 'Mật khẩu mới phải khác mật khẩu cũ!' });
        }

        const hash = await bcrypt.hash(newPassword, 10);
        await pool.query(
            'UPDATE users SET password = $1 WHERE id = $2',
            [hash, req.user.id]
        );

        res.json({ message: 'Đổi mật khẩu thành công 🔐' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- GET /api/account ---------- */
router.get('/', async (req, res) => {
    try {
        const pool = await conn;
        const result = await pool.query(
            'SELECT id, email, display_name, avatar FROM users WHERE id = $1',
            [req.user.id]
        );

        const row = result.rows[0];
        if (!row) {
            return res.status(404).json({ message: 'Không tìm thấy người dùng.' });
        }

        res.json({ user: thongTinNguoiDung(row), avatar: row.avatar || '' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

/* ---------- PUT /api/account/avatar ---------- */
const AVATAR_REGEX = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const AVATAR_MAX_LENGTH = 200000; // khoảng 150KB ảnh

router.put('/avatar', async (req, res) => {
    try {
        const avatar = String(req.body.avatar || '');

        if (!AVATAR_REGEX.test(avatar)) {
            return res.status(400).json({ message: 'Ảnh không hợp lệ!' });
        }
        if (avatar.length > AVATAR_MAX_LENGTH) {
            return res.status(400).json({ message: 'Ảnh quá lớn, hãy chọn ảnh nhỏ hơn!' });
        }

        const pool = await conn;
        await pool.query(
            'UPDATE users SET avatar = $1 WHERE id = $2',
            [avatar, req.user.id]
        );

        res.json({ message: 'Đổi ảnh đại diện thành công 🌸' });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: 'Lỗi máy chủ, vui lòng thử lại.' });
    }
});

export default router;