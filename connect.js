import sql from 'mssql';

const config = {
    server: process.env.DB_SERVER,
    port: Number(process.env.DB_PORT || 1433),
    database: process.env.DB_NAME || 'BAKA',
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    options: {
        encrypt: true,
        trustServerCertificate: process.env.DB_TRUST_CERT !== 'false'
    }
};

// Tạo kết nối SQL Server
export const conn = new sql.ConnectionPool(config)
    .connect()
    .then(pool => {
        console.log('Kết nối SQL Server thành công!');
        return pool;
    })
    .catch(err => {
        console.log('Kết nối SQL Server thất bại!');
        console.log(err);
        throw err;
    });

// Xuất thư viện SQL
export { sql };