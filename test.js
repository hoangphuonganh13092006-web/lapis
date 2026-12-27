
import { conn } from './connect.js';

try {
    const pool = await conn;

    const result = await pool.request().query(
        'SELECT DB_NAME() AS DatabaseName'
    );

    console.log(result.recordset);

} catch (error) {
    console.log(error);
}
