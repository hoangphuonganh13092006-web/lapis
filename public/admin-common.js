// Chưa đăng nhập thì đưa về trang đăng nhập
if (!sessionStorage.getItem('baka_token')) {
    window.location.href = 'index.html';
}

const MOODS = [
    { id: 'great', emoji: '😄', label: 'Rất vui',     color: '#FFD58A' },
    { id: 'happy', emoji: '😊', label: 'Vui',         color: '#9BE3B5' },
    { id: 'calm',  emoji: '😐', label: 'Bình thường', color: '#8ECDF5' },
    { id: 'tired', emoji: '😴', label: 'Mệt mỏi',     color: '#C3B1F5' },
    { id: 'sad',   emoji: '😢', label: 'Buồn',        color: '#8EA2F7' },
    { id: 'angry', emoji: '😠', label: 'Tức giận',    color: '#FF8FAB' }
];

/* ---------- Gọi API (tự gắn token) ---------- */
function clearSession() {
    sessionStorage.removeItem('baka_token');
    sessionStorage.removeItem('baka_user');
    sessionStorage.removeItem('baka_role');
    window.location.href = 'index.html';
}

function logout() {
    if (confirm('Bạn có muốn đăng xuất không?')) clearSession();
}

async function api(url, method, body) {
    const res = await fetch(url, {
        method: method || 'GET',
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
        const err = new Error(data.message || 'Có lỗi xảy ra.');
        err.status = res.status;
        throw err;
    }
    return data;
}

/* ---------- Tiện ích ---------- */
const $ = id => document.getElementById(id);

function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
}

let toastTimer;
function toast(message, type) {
    const t = $('adToast');
    t.textContent = message;
    t.className = 'ad-toast show' + (type === 'error' ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3000);
}

// "2026-12-03 14:05" -> "14:05" nếu là hôm nay, ngược lại "03/12 14:05"
function showTime(s) {
    if (!s) return '';
    const d = s.slice(0, 10);
    const hm = s.slice(11, 16);
    const now = new Date();
    const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
    return d === today ? hm : d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + hm;
}

function userName(u) {
    return u.displayName || (u.email ? u.email.split('@')[0] : 'Người dùng');
}

// Không phải admin: báo và quay về trang chủ
function handleError(err) {
    if (err.status === 403) {
        const box = $('adError');
        box.textContent = err.message + ' Đang quay về trang chủ...';
        box.hidden = false;
        document.querySelectorAll('.ad-main-content').forEach(function (n) { n.hidden = true; });
        setTimeout(function () { window.location.href = 'trangchu.html'; }, 2000);
        return;
    }
    toast(err.message, 'error');
}