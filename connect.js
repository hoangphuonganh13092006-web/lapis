
import sql from 'mssql/msnodesqlv8.js';

const config = {
    server: 'LAPTOP-0C2M54CO\\SQLEXPRESS',
    database: 'BAKA',
    driver: 'msnodesqlv8',
    options: {
        trustedConnection: false,
        trustServerCertificate: true
    },
    connectionString:
        'Driver={ODBC Driver 18 for SQL Server};' +
        'Server=LAPTOP-0C2M54CO\\SQLEXPRESS;' +
        'Database=BAKA;' +
        'Uid=sa;' +
        'Pwd=123;' +
        'TrustServerCertificate=yes;'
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
