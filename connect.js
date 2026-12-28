import pg from 'pg';

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
    console.error('Thiếu biến môi trường DATABASE_URL!');
}

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    }
});

// Giữ tên export `conn` để các file cũ ít phải đổi nhất (trả về Pool đã test kết nối)
export const conn = pool.connect()
    .then(client => {
        client.release();
        console.log('Kết nối PostgreSQL thành công!');
        return pool;
    })
    .catch(err => {
        console.error('Kết nối PostgreSQL thất bại!');
        console.error(err);
        throw err;
    });

// Xuất thêm pool nếu cần dùng trực tiếp
export { pool };