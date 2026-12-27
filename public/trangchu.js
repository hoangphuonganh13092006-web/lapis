const MOODS = [
    { id: "great", emoji: "😄", label: "Rất vui",     color: "#FFD58A" },
    { id: "happy", emoji: "😊", label: "Vui",         color: "#9BE3B5" },
    { id: "calm",  emoji: "😐", label: "Bình thường", color: "#8ECDF5" },
    { id: "tired", emoji: "😴", label: "Mệt mỏi",     color: "#C3B1F5" },
    { id: "sad",   emoji: "😢", label: "Buồn",        color: "#8EA2F7" },
    { id: "angry", emoji: "😠", label: "Tức giận",    color: "#FF8FAB" },
];

const DOW = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

// Mỗi ngày hiện một gợi ý khác nhau (đổi theo ngày trong năm)
const PROMPTS = [
    "Điều gì khiến bạn mỉm cười hôm nay?",
    "Một điều nhỏ bạn biết ơn trong ngày hôm nay là gì?",
    "Hôm nay bạn đã học được điều gì mới?",
    "Nếu gửi một lời nhắn cho bạn của ngày mai, bạn sẽ viết gì?",
    "Khoảnh khắc nào hôm nay bạn muốn giữ lại thật lâu?",
    "Có điều gì đang làm bạn lo lắng? Hãy viết ra cho nhẹ lòng nhé.",
    "Hôm nay bạn tự hào về điều gì ở bản thân?",
    "Ai là người bạn muốn cảm ơn, và vì sao?",
    "Kể về một bữa ăn ngon bạn vừa có.",
    "Bạn mong đợi điều gì trong những ngày sắp tới?",
    "Điều gì khiến bạn mệt mỏi, và bạn cần gì để nghỉ ngơi?",
    "Hôm nay thời tiết và tâm trạng của bạn thế nào?",
    "Một thói quen nhỏ bạn muốn bắt đầu là gì?",
    "Kể về một cuộc trò chuyện đáng nhớ hôm nay.",
];

// Chưa đăng nhập thì đưa về trang đăng nhập
if (!sessionStorage.getItem('baka_token')) {
    window.location.href = 'index.html';
}

/* ---------- Tiện ích ---------- */
function getUser() {
    try {
        return JSON.parse(sessionStorage.getItem('baka_user'));
    } catch (e) { return null; }
}
const user = getUser();

// Ngày dạng yyyy-mm-dd theo giờ địa phương
function isoLocal(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

// Đổi "YYYY-MM-DD" thành số ngày (không lệch múi giờ) để so sánh liên tiếp
function dayNumber(key) {
    const [y, m, d] = key.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

function moodById(id) {
    return MOODS.find(m => m.id === id) || null;
}

const today = new Date();
const todayIso = isoLocal(today);

/* ---------- Gọi API (tự gắn token) ---------- */
async function api(url, method = 'GET', body) {
    const res = await fetch(url, {
        method,
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + sessionStorage.getItem('baka_token')
        },
        body: body ? JSON.stringify(body) : undefined
    });

    let data = {};
    try { data = await res.json(); } catch (e) { /* không có nội dung */ }

    if (res.status === 401) {
        clearSession();
        throw new Error(data.message || 'Hết phiên đăng nhập.');
    }
    if (!res.ok) {
        throw new Error(data.message || 'Có lỗi xảy ra.');
    }
    return data;
}

function clearSession() {
    sessionStorage.removeItem('baka_token');
    sessionStorage.removeItem('baka_user');
    window.location.href = 'index.html';
}

/* ---------- Lời chào ---------- */
function renderHeader() {
    const h = today.getHours();
    const part = h < 11 ? "Chào buổi sáng" : h < 14 ? "Chào buổi trưa" : h < 18 ? "Chào buổi chiều" : "Chào buổi tối";
    const name = user && (user.displayName || (user.email ? user.email.split('@')[0] : ''));
    document.getElementById('greeting').textContent = name ? `${part}, ${name}!` : `${part}!`;
    document.getElementById('todayText').textContent = today.toLocaleDateString('vi-VN', {
        weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric'
    });
}

/* ---------- Số liệu nhanh (chuỗi ngày, tổng, cảm xúc nổi bật) ---------- */
function computeCurrentStreak(dates) {
    const set = new Set(dates.map(dayNumber));
    const t = dayNumber(todayIso);
    // Hôm nay chưa viết thì tính từ hôm qua
    let cursor = set.has(t) ? t : t - 1;
    let streak = 0;
    while (set.has(cursor)) { streak++; cursor--; }
    return streak;
}

function renderStats(moodsByDate) {
    const dates = moodsByDate ? Object.keys(moodsByDate) : [];

    if (!moodsByDate) {
        ['statStreak', 'statTotal', 'statTopMood'].forEach(id => {
            document.getElementById(id).textContent = '–';
        });
        return;
    }

    const streak = computeCurrentStreak(dates);
    document.getElementById('statStreak').textContent = `${streak} ngày`;
    document.getElementById('statStreakSub').textContent = streak
        ? "Tuyệt vời, cứ tiếp tục nhé!"
        : "Viết hôm nay để bắt đầu chuỗi mới";

    const prefix = todayIso.slice(0, 7) + '-';
    const monthDates = dates.filter(d => d.startsWith(prefix));
    document.getElementById('statTotal').textContent = `${dates.length} ngày`;
    document.getElementById('statTotalSub').textContent = `Tháng này: ${monthDates.length} ngày`;

    // Cảm xúc xuất hiện nhiều nhất trong tháng
    const counts = {};
    monthDates.forEach(d => {
        const id = moodsByDate[d].mood;
        counts[id] = (counts[id] || 0) + 1;
    });
    const topId = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const top = moodById(topId);

    document.getElementById('statTopMood').textContent = top ? `${top.emoji} ${top.label}` : '–';
    document.getElementById('statTopMoodSub').textContent = top
        ? `${counts[topId]} ngày trong tháng này`
        : "Chưa có dữ liệu tháng này";
}

/* ---------- 1. Nhật kí hôm nay ---------- */
function plainSnippet(text, max) {
    let s = String(text || '').trim().replace(/\s+/g, ' ');
    if (s.length > max) s = s.slice(0, max) + '…';
    return s;
}

function renderDiary(entry, failed) {
    const body = document.getElementById('diaryBody');
    const btn = document.getElementById('diaryBtn');
    const more = document.getElementById('diaryMore');

    body.innerHTML = '';

    if (failed) {
        const p = document.createElement('div');
        p.className = 'd-empty';
        p.textContent = "Không tải được nhật kí hôm nay. Hãy kiểm tra server rồi tải lại trang.";
        body.appendChild(p);
        btn.textContent = "Thêm nhật kí hôm nay";
        btn.href = "nhatky.html?new=1";
        more.hidden = true;
        return;
    }

    if (entry) {
        const mood = moodById(entry.mood);
        const t = document.createElement('div');
        t.className = 'd-title';
        t.textContent = `${mood ? mood.emoji + ' ' : ''}${entry.title || ''}`.trim();

        const p = document.createElement('div');
        p.className = 'd-text';
        p.textContent = plainSnippet(entry.content, 160);
        body.append(t, p);

        btn.textContent = "Sửa nhật kí hôm nay";
        btn.href = `nhatky.html?edit=${entry.id}`;
        more.hidden = false;
    } else {
        const p = document.createElement('div');
        p.className = 'd-empty';
        p.textContent = "Hôm nay bạn chưa viết gì. Dành vài phút kể cho lapis nghe về ngày của bạn nhé.";
        body.appendChild(p);

        btn.textContent = "Thêm nhật kí hôm nay";
        btn.href = "nhatky.html?new=1";
        more.hidden = true;
    }
}

/* ---------- 2. Tâm trạng: chọn rồi sang trang viết nhật kí ----------
   Chưa lưu gì ở đây. Cảm xúc chỉ được ghi vào database khi bạn bấm "Lưu nhật kí". */
function pickMood(moodId) {
    window.location.href = `nhatky.html?mood=${encodeURIComponent(moodId)}`;
}

function renderMoodPicker(currentId) {
    const grid = document.getElementById('moodGrid');
    grid.innerHTML = '';

    MOODS.forEach(m => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mood-btn' + (m.id === currentId ? ' active' : '');
        b.style.background = m.id === currentId ? m.color : m.color + '55';
        b.setAttribute('aria-pressed', m.id === currentId ? 'true' : 'false');
        b.innerHTML = `<span class="em">${m.emoji}</span><span>${m.label}</span>`;
        b.addEventListener('click', () => pickMood(m.id));
        grid.appendChild(b);
    });

    const cur = moodById(currentId);
    document.getElementById('moodNote').textContent = cur
        ? `Hôm nay bạn đang cảm thấy: ${cur.label.toLowerCase()}. Chạm một cảm xúc để viết nhật kí với cảm xúc đó.`
        : "Chạm vào một cảm xúc để bắt đầu viết nhật kí.";
}

/* ---------- 3. Lịch tuần ---------- */
let weekOffset = 0;
let weekToken = 0; // bỏ qua kết quả cũ khi bấm chuyển tuần nhanh

async function renderWeek() {
    const token = ++weekToken;
    const grid = document.getElementById('weekGrid');

    // Tìm thứ Hai của tuần đang xem
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const diff = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - diff + weekOffset * 7);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);

    const fmt = d => d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
    document.getElementById('weekRange').textContent = `${fmt(start)} – ${fmt(end)}`;

    const info = {};
    try {
        const data = await api('/api/stats/week?start=' + isoLocal(start));
        data.days.forEach(d => { info[d.date] = d; });
    } catch (e) { /* lỗi thì vẽ tuần trống */ }

    if (token !== weekToken) return;

    grid.innerHTML = '';
    for (let i = 0; i < 7; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        const iso = isoLocal(d);
        const day = info[iso] || {};
        const mood = moodById(day.mood);
        const hasDiary = (day.entryCount || 0) > 0;

        const cell = document.createElement('div');
        cell.className = 'day'
            + (iso === todayIso ? ' today' : '')
            + (iso > todayIso ? ' future' : '')
            + (hasDiary ? ' clickable' : '');
        if (mood) cell.style.background = mood.color + '66';
        cell.innerHTML = `
            <span class="dow">${DOW[d.getDay()]}</span>
            <span class="dom">${d.getDate()}</span>
            <span class="dmood ${mood ? '' : 'none'}">${mood ? mood.emoji : '·'}</span>
            <span class="dlabel">${mood ? mood.label : ''}</span>
            <span class="ddiary">${hasDiary ? '✎ Có nhật kí' : ''}</span>
        `;
        if (hasDiary) {
            cell.title = 'Xem nhật kí ngày này';
            cell.addEventListener('click', () => {
                window.location.href = `nhatky.html?date=${iso}`;
            });
        }
        grid.appendChild(cell);
    }
}

document.getElementById('prevWeek').addEventListener('click', () => { weekOffset--; renderWeek(); });
document.getElementById('nextWeek').addEventListener('click', () => { weekOffset++; renderWeek(); });
document.getElementById('thisWeek').addEventListener('click', () => { weekOffset = 0; renderWeek(); });

/* ---------- Gợi ý viết hôm nay ---------- */
function renderPrompt() {
    const prompt = PROMPTS[dayNumber(todayIso) % PROMPTS.length];
    document.getElementById('promptText').textContent = prompt;
    document.getElementById('promptBtn').href = 'nhatky.html?new=1&title=' + encodeURIComponent(prompt);
}

/* ---------- Nhật kí gần đây ---------- */
function renderRecent(entries, failed) {
    const list = document.getElementById('recentList');
    list.innerHTML = '';

    if (failed || !entries || entries.length === 0) {
        const p = document.createElement('div');
        p.className = 'recent-empty';
        p.textContent = failed
            ? "Không tải được nhật kí gần đây."
            : "Bạn chưa có trang nhật kí nào. Hãy viết trang đầu tiên nhé!";
        list.appendChild(p);
        return;
    }

    entries.forEach(entry => {
        const mood = moodById(entry.mood);

        const a = document.createElement('a');
        a.className = 'recent-item';
        a.href = `nhatky.html?edit=${entry.id}`;

        const m = document.createElement('div');
        m.className = 'r-mood';
        m.textContent = mood ? mood.emoji : '📝';

        const info = document.createElement('div');
        info.className = 'r-info';

        const t = document.createElement('div');
        t.className = 'r-title';
        t.textContent = entry.title || '(Không có tiêu đề)';

        const meta = document.createElement('div');
        meta.className = 'r-meta';
        meta.textContent = `${entry.displayDate} · ${plainSnippet(entry.content, 50)}`;

        info.append(t, meta);
        a.append(m, info);
        list.appendChild(a);
    });
}

/* ---------- Đăng xuất ---------- */
function logout() {
    if (confirm("Bạn có muốn đăng xuất không?")) {
        clearSession();
    }
}

/* ---------- Khởi động ---------- */
async function init() {
    renderHeader();
    renderPrompt();
    renderMoodPicker(null);
    renderWeek();

    const [moodsRes, todayRes, recentRes] = await Promise.allSettled([
        api('/api/stats/moods'),
        api('/api/diary?date=' + todayIso + '&limit=1'),
        api('/api/diary?limit=4')
    ]);

    const moodsByDate = moodsRes.status === 'fulfilled' ? moodsRes.value.entries : null;
    renderStats(moodsByDate);
    renderMoodPicker(moodsByDate && moodsByDate[todayIso] ? moodsByDate[todayIso].mood : null);

    if (todayRes.status === 'fulfilled') {
        renderDiary(todayRes.value.entries[0] || null, false);
    } else {
        renderDiary(null, true);
    }

    if (recentRes.status === 'fulfilled') {
        renderRecent(recentRes.value.entries, false);
    } else {
        renderRecent(null, true);
    }
}

init();