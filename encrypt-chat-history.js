// Mã hóa các tin nhắn chat CŨ (đang lưu chữ thô) trong bảng Chat_Messages.
// Chạy sau khi đã đặt CHAT_ENCRYPT_KEY trong .env.
//
//   node encrypt-chat-history.js --dry   chỉ đếm, không sửa gì
//   node encrypt-chat-history.js         mã hóa thật
//
// An toàn: mỗi dòng được mã hóa rồi GIẢI MÃ THỬ và so sánh với bản gốc trước khi ghi đè.
// Dòng đã mã hóa (bắt đầu bằng enc:v1:) được bỏ qua nên chạy lại nhiều lần cũng không sao.
// Nên sao lưu database trước khi chạy.
import sql from 'mssql';
import { conn } from './connect.js';
import { mahoa, giaiMaHopLe, chatAad, kiemTraKhoa, daMaHoa } from './router/chatCrypto.js';

const dry = process.argv.includes('--dry');

try {
    kiemTraKhoa();
    const pool = await conn;

    let lastId = 0, daMa = 0, boQua = 0, loi = 0, canMa = 0;

    for (;;) {
        const r = await pool.request()
            .input('last', sql.Int, lastId)
            .query('SELECT TOP (200) Id, User_Id, Content FROM Chat_Messages WHERE Id > @last ORDER BY Id ASC');

        if (r.recordset.length === 0) break;

        for (const row of r.recordset) {
            lastId = row.Id;

            if (daMaHoa(row.Content)) { boQua++; continue; }
            canMa++;
            if (dry) continue;

            const aad = chatAad(row.User_Id);
            const enc = mahoa(row.Content, aad);
            const kiemTra = giaiMaHopLe(enc, aad);

            if (!kiemTra.ok || kiemTra.text !== row.Content) {
                console.log('Bỏ qua dòng Id =', row.Id, '(giải mã thử không khớp, giữ nguyên bản gốc)');
                loi++;
                continue;
            }

            await pool.request()
                .input('id', sql.Int, row.Id)
                .input('content', sql.NVarChar(sql.MAX), enc)
                .query('UPDATE Chat_Messages SET Content = @content WHERE Id = @id');
            daMa++;
        }
    }

    if (dry) {
        console.log(`Chế độ thử: có ${canMa} tin nhắn cần mã hóa, ${boQua} tin nhắn đã mã hóa sẵn. Chưa sửa gì.`);
    } else {
        console.log(`Xong. Đã mã hóa ${daMa} tin nhắn, bỏ qua ${boQua} tin đã mã hóa sẵn, ${loi} tin lỗi (giữ nguyên).`);
    }
} catch (err) {
    console.log('Lỗi:', err.message);
}

process.exit(0);