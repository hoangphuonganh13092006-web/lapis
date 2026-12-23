import sql from 'mssql';

const useEnv = Boolean(process.env.DB_SERVER);

const config = useEnv
  ? {
      server: process.env.DB_SERVER,
      database: process.env.DB_NAME || 'BAKA',
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      port: Number(process.env.DB_PORT || 1433),
      options: {
        encrypt: true,
        trustServerCertificate: process.env.DB_TRUST_CERT === 'true',
      },
    }
  : {
      server: 'localhost\\SQLEXPRESS',
      database: 'BAKA',
      driver: 'msnodesqlv8',
      options: {
        trustedConnection: false,
        trustServerCertificate: true,
      },
      connectionString:
        'Driver={ODBC Driver 18 for SQL Server};' +
        'Server=localhost\\SQLEXPRESS;' +
        'Database=BAKA;' +
        'Uid=sa;' +
        'Pwd=123;' +
        'TrustServerCertificate=yes;',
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
