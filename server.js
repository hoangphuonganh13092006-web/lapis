import express from 'express';
import authRouter from './router/auth.js';
import diaryRouter from './router/diary.js';
import statsRouter from './router/stats.js';
import accountRouter from './router/account.js';
import chatRouter from './router/chat.js';
import insightRouter from './router/insight.js';
import feedbackRouter from './router/feedback.js';
import adminRouter from './router/admin.js';
import summaryRouter from './router/summary.js';
// Khởi tạo ứng dụng Express
const app = express();

// Khai báo cổng chạy Backend
const PORT = 3000;

// Cho phép Backend nhận dữ liệu JSON
// Giới hạn 300kb để đủ cho ảnh đại diện (đã thu nhỏ)
app.use(express.json({ limit: '300kb' }));

// Cho phép đọc dữ liệu từ form HTML
app.use(express.urlencoded({ extended: true }));

// Ghi nhật ký mỗi lần trang gọi API, để biết yêu cầu có tới server không
app.use('/api', (req, res, next) => {
    res.on('finish', () => {
        console.log(`[API] ${req.method} ${req.originalUrl} -> ${res.statusCode}`);
    });
    next();
});

// API đăng ký / đăng nhập
app.use('/api/auth', authRouter);

// API nhật ký (thêm / sửa / xóa / xem)
app.use('/api/diary', diaryRouter);

// API thống kê cảm xúc
app.use('/api/stats', statsRouter);

// API tài khoản (đổi tên / email / mật khẩu)
app.use('/api/account', accountRouter);

// API trò chuyện với AI
app.use('/api/chat', chatRouter);
app.use('/api/summary', summaryRouter);
//api thống kê ai
app.use('/api/insight', insightRouter);
// API phản hồi của người dùng gửi cho admin
app.use('/api/feedback', feedbackRouter);

// API quản trị (chỉ admin)
app.use('/api/admin', adminRouter);

// API kiểm tra kết nối SQL Server
app.get('/api/test-db', async (req, res) => {
    try {
        // Import kết nối database
        const { conn } = await import('./connect.js');

        // Lấy đối tượng kết nối
        const pool = await conn;

        // Truy vấn database
        const result = await pool.request().query(
            'SELECT DB_NAME() AS TenDatabase'
        );

        res.json({
            success: true,
            message: 'Kết nối SQL Server thành công!',
            database: result.recordset[0].TenDatabase
        });

    } catch (error) {
        console.log(error);

        res.status(500).json({
            success: false,
            message: 'Kết nối SQL Server thất bại!'
        });
    }
});

// Phục vụ giao diện: mọi file trong thư mục "public" (index.html, css, js...)
// Vào http://localhost:3000 sẽ tự mở public/index.html
app.use(express.static('public'));

// Khởi chạy server
app.listen(PORT, () => {
    console.log(`BAKA đang chạy tại http://localhost:${PORT}`);
});