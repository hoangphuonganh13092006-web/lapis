// Gọi Google Gemini qua REST (miễn phí với key lấy từ Google AI Studio).
// Cấu hình bằng file .env:
//   GEMINI_API_KEY=khóa_của_bạn          (bắt buộc)
//   GEMINI_MODEL=gemini-3.8-flash         (tùy chọn, đổi nếu Google đổi tên model)

const DEFAULT_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_MODEL = 'gemini-3.8-flash';
const TIMEOUT_MS = 30000;

// Dùng khi AI từ chối trả lời (bộ lọc an toàn), để người dùng vẫn nhận được lời quan tâm
const FALLBACK_REPLY =
    'Mình rất tiếc vì mình chưa thể trả lời trọn vẹn điều này, nhưng mình vẫn ở đây lắng nghe bạn. ' +
    'Nếu bạn đang cảm thấy rất tệ hoặc bất an, hãy nói với một người thân tin cậy hoặc liên hệ dịch vụ hỗ trợ tại địa phương ngay nhé. ' +
    'Bạn muốn kể cho mình nghe thêm không? 🌷';

const BLOCK_REASONS = ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'RECITATION', 'OTHER'];

function loi(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
}

// Bỏ khoảng trắng và dấu nháy thừa quanh giá trị đọc từ .env
function lamSach(giaTri) {
    return String(giaTri || '').trim().replace(/^["']|["']$/g, '');
}

// Đổi lịch sử chat sang định dạng của Gemini: vai trò "user" / "model", xen kẽ nhau,
// và bắt đầu bằng "user".
export function taoNoiDung(history, message) {
    const turns = history.map(m => ({
        role: m.role === 'ai' ? 'model' : 'user',
        text: String(m.content)
    }));
    turns.push({ role: 'user', text: String(message) });

    const contents = [];
    for (const t of turns) {
        const last = contents[contents.length - 1];
        if (last && last.role === t.role) {
            last.parts[0].text += '\n' + t.text; // gộp các lượt liên tiếp cùng vai trò
        } else {
            contents.push({ role: t.role, parts: [{ text: t.text }] });
        }
    }

    while (contents.length && contents[0].role !== 'user') contents.shift();
    return contents;
}

// Trả về câu trả lời của AI (chuỗi). Lỗi được ném ra kèm err.status và thông báo tiếng Việt.
export async function hoiAI(systemPrompt, history, message) {
    const apiKey = lamSach(process.env.GEMINI_API_KEY);
    const model = lamSach(process.env.GEMINI_MODEL) || DEFAULT_MODEL;
    const base = lamSach(process.env.GEMINI_BASE_URL) || DEFAULT_BASE;

    if (!apiKey) {
        throw loi(503, 'Máy chủ chưa có khóa AI. Hãy thêm GEMINI_API_KEY vào file .env rồi chạy lại server.');
    }

    const url = `${base}/models/${encodeURIComponent(model)}:generateContent`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
        let res;
        try {
            res = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey
                },
                body: JSON.stringify({
                    system_instruction: { parts: [{ text: systemPrompt }] },
                    contents: taoNoiDung(history, message),
                    generationConfig: { temperature: 0.7, maxOutputTokens: 2048 }
                }),
                signal: controller.signal
            });
        } catch (e) {
            console.log('[AI] Không kết nối được tới Gemini:', e.name === 'AbortError' ? 'quá thời gian chờ' : e.message);
            throw loi(502, e.name === 'AbortError'
                ? 'AI phản hồi quá lâu, bạn thử lại nhé.'
                : 'Không kết nối được tới dịch vụ AI. Hãy kiểm tra mạng rồi thử lại.');
        }

        if (!res.ok) {
            const text = await res.text();
            let chiTiet = '';
            try { chiTiet = JSON.parse(text).error.message || ''; } catch (e) { /* không phải JSON */ }
            console.log('[AI] Gemini trả về lỗi', res.status, (chiTiet || text).slice(0, 300));

            let thongBao = 'AI đang gặp sự cố, bạn thử lại sau nhé.';
            if (res.status === 429) {
                thongBao = 'AI đang quá tải hoặc đã hết lượt miễn phí. Bạn thử lại sau ít phút nhé.';
            } else if (res.status === 404) {
                thongBao = 'Tên mô hình AI không hợp lệ. Hãy kiểm tra GEMINI_MODEL trong file .env.';
            } else if (res.status === 401 || res.status === 403 || /api key/i.test(chiTiet)) {
                thongBao = 'Khóa AI (GEMINI_API_KEY) không được chấp nhận. Hãy kiểm tra lại khóa trong file .env.';
            } else if (res.status === 400) {
                thongBao = 'Yêu cầu gửi tới AI không hợp lệ. Hãy xem dòng [AI] trong cửa sổ terminal.';
            }
            throw loi(502, thongBao);
        }

        const data = await res.json();
        const ungVien = data.candidates && data.candidates[0];
        const parts = ungVien && ungVien.content && ungVien.content.parts ? ungVien.content.parts : [];

        // Bỏ các phần "suy nghĩ" nội bộ của model, chỉ lấy chữ trả lời
        const text = parts
            .filter(p => !p.thought && typeof p.text === 'string')
            .map(p => p.text)
            .join('')
            .trim();

        if (text) return text;

        const biChan = (data.promptFeedback && data.promptFeedback.blockReason)
            || (ungVien && BLOCK_REASONS.includes(ungVien.finishReason));
        if (biChan) {
            console.log('[AI] Gemini từ chối trả lời (bộ lọc an toàn):', biChan);
            return FALLBACK_REPLY;
        }

        console.log('[AI] Gemini trả về rỗng:', JSON.stringify(data).slice(0, 300));
        throw loi(502, 'AI chưa trả lời được, bạn thử lại nhé.');
    } finally {
        clearTimeout(timer);
    }
}