// Chưa đăng nhập thì đưa về trang đăng nhập
if (!sessionStorage.getItem('baka_token')) {
    window.location.href = 'index.html';
}

const box = document.getElementById('chatMessages');
const form = document.getElementById('chatForm');
const input = document.getElementById('chatInput');
const btnSend = document.getElementById('btnSend');
const suggest = document.getElementById('chatSuggest');

const tabChat = document.getElementById('tabChat');
const tabFeedback = document.getElementById('tabFeedback');
const btnClear = document.getElementById('btnClear');
const statusBar = document.getElementById('chatStatus');
const noteEl = document.getElementById('chatNote');

let sending = false;
let mode = 'chat';        // 'chat' = tâm sự với AI, 'feedback' = nhắn với admin
let loadSeq = 0;          // bỏ qua kết quả cũ khi người dùng đổi tab nhanh
let feedbackTimer = null;
let lastFeedbackId = 0;

const WELCOME = "Chào bạn, mình là lapis 🌷\nHôm nay của bạn thế nào? Bạn cứ kể cho mình nghe nhé, chuyện vui hay buồn gì mình cũng lắng nghe.";
const FEEDBACK_WELCOME = "Bạn có góp ý, báo lỗi hay câu hỏi gì cho quản trị viên của lapis? Cứ nhắn ở đây nhé. Hệ thống sẽ ghi nhận và quản trị viên sẽ trả lời bạn ngay trong khung này.";

const NOTE_CHAT = "lapis là AI, không thay thế bác sĩ hay chuyên gia tâm lý. Nếu bạn đang gặp khủng hoảng, hãy liên hệ người thân hoặc đường dây hỗ trợ tại địa phương.";
const NOTE_FEEDBACK = "Tin nhắn ở đây được gửi tới quản trị viên của lapis, không phải AI. Vui lòng không chia sẻ mật khẩu hay thông tin nhạy cảm.";

/* ---------- Gọi API (tự gắn token) ---------- */
function clearSession() {
    sessionStorage.removeItem('baka_token');
    sessionStorage.removeItem('baka_user');
    sessionStorage.removeItem('baka_role');
    window.location.href = 'index.html';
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
        throw new Error(data.message || 'Có lỗi xảy ra.');
    }
    return data;
}

/* ---------- Vẽ tin nhắn ---------- */
function scrollToBottom() {
    box.scrollTop = box.scrollHeight;
}

function addMessage(role, text, time, label) {
    const div = document.createElement('div');
    div.className = 'msg ' + role;

    if (label) {
        const w = document.createElement('span');
        w.className = 'who';
        w.textContent = label;
        div.appendChild(w);
    }

    div.appendChild(document.createTextNode(text)); // text node để tránh chèn HTML

    if (time && role !== 'error') {
        const t = document.createElement('span');
        t.className = 'time';
        t.textContent = time;
        div.appendChild(t);
    }

    box.appendChild(div);
    scrollToBottom();
    return div;
}

function nowTime() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

let typingEl = null;

function showTyping() {
    typingEl = document.createElement('div');
    typingEl.className = 'typing';
    typingEl.innerHTML = '<span></span><span></span><span></span>';
    box.appendChild(typingEl);
    scrollToBottom();
}

function hideTyping() {
    if (typingEl) {
        typingEl.remove();
        typingEl = null;
    }
}

/* ---------- Lịch sử trò chuyện ---------- */
async function loadHistory() {
    const seq = ++loadSeq;
    box.innerHTML = '';

    try {
        const data = await api('/api/chat');
        if (seq !== loadSeq || mode !== 'chat') return;

        if (data.messages.length === 0) {
            addMessage('ai', WELCOME);
            suggest.hidden = false;
        } else {
            data.messages.forEach(function (m) {
                addMessage(m.role === 'ai' ? 'ai' : 'user', m.content, m.time);
            });
            suggest.hidden = true;
        }
    } catch (err) {
        if (seq !== loadSeq || mode !== 'chat') return;
        addMessage('ai', WELCOME);
        addMessage('error', 'Không tải được lịch sử trò chuyện: ' + err.message);
    }
}

/* ---------- Phản hồi với admin ---------- */
const SENDER_LABEL = { admin: 'Quản trị viên', system: 'Hệ thống' };

function renderFeedback(data, keepScroll) {
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = '';

    addMessage('system', FEEDBACK_WELCOME);

    data.messages.forEach(function (m) {
        const time = m.createdAt ? m.createdAt.slice(11, 16) : '';
        addMessage(m.sender, m.content, time, SENDER_LABEL[m.sender]);
    });

    lastFeedbackId = data.messages.length ? data.messages[data.messages.length - 1].id : 0;

    if (keepScroll && !nearBottom) return;
    scrollToBottom();
}

async function loadFeedback() {
    const seq = ++loadSeq;
    box.innerHTML = '';

    try {
        const data = await api('/api/feedback');
        if (seq !== loadSeq || mode !== 'feedback') return;
        renderFeedback(data, false);
    } catch (err) {
        if (seq !== loadSeq || mode !== 'feedback') return;
        addMessage('system', FEEDBACK_WELCOME);
        addMessage('error', 'Không tải được phản hồi: ' + err.message);
    }
}

// Tự kiểm tra tin mới của admin mỗi 8 giây khi đang ở tab phản hồi
function startPolling() {
    stopPolling();
    feedbackTimer = setInterval(async function () {
        if (document.hidden || sending || mode !== 'feedback') return;
        try {
            const data = await api('/api/feedback');
            const last = data.messages.length ? data.messages[data.messages.length - 1].id : 0;
            if (mode === 'feedback' && last !== lastFeedbackId) renderFeedback(data, true);
        } catch (e) { /* bỏ qua lỗi tạm thời */ }
    }, 8000);
}

function stopPolling() {
    if (feedbackTimer) {
        clearInterval(feedbackTimer);
        feedbackTimer = null;
    }
}

/* ---------- Đổi giữa hai chế độ ---------- */
function setMode(next) {
    if (next === mode || sending) return;
    mode = next;
    hideTyping();

    const isChat = mode === 'chat';
    tabChat.classList.toggle('active', isChat);
    tabFeedback.classList.toggle('active', !isChat);
    btnClear.hidden = !isChat;
    suggest.hidden = true;

    statusBar.classList.toggle('feedback', !isChat);
    statusBar.textContent = isChat
        ? '● lapis đang online'
        : '📮 Bạn đang nhắn với quản trị viên. Quản trị viên sẽ trả lời khi có thể.';
    input.placeholder = isChat
        ? 'Nhập điều bạn muốn chia sẻ... (Enter để gửi, Shift+Enter xuống dòng)'
        : 'Nhập góp ý hoặc câu hỏi cho admin... (Enter để gửi)';
    noteEl.textContent = isChat ? NOTE_CHAT : NOTE_FEEDBACK;

    if (isChat) {
        stopPolling();
        loadHistory();
    } else {
        loadFeedback();
        startPolling();
    }
    input.focus();
}

tabChat.addEventListener('click', function () { setMode('chat'); });
tabFeedback.addEventListener('click', function () { setMode('feedback'); });

/* ---------- Gửi tin nhắn ---------- */
function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 140) + 'px';
}

async function sendMessage(text) {
    text = text.trim();
    if (!text || sending) return;

    sending = true;
    btnSend.disabled = true;
    suggest.hidden = true;

    const sentMode = mode;
    const userBubble = addMessage('user', text, nowTime());
    input.value = '';
    autosize();
    if (sentMode === 'chat') showTyping();

    try {
        if (sentMode === 'feedback') {
            const data = await api('/api/feedback', 'POST', { message: text });
            if (mode === 'feedback') renderFeedback(data, false);
        } else {
            const data = await api('/api/chat', 'POST', { message: text });
            hideTyping();
            if (mode === 'chat') addMessage('ai', data.reply, nowTime());
        }
    } catch (err) {
        hideTyping();
        // Tin nhắn chưa được lưu: bỏ bong bóng và trả chữ về ô nhập để bạn gửi lại
        userBubble.remove();
        if (!input.value) {
            input.value = text;
            autosize();
        }
        addMessage('error', err.message);
    } finally {
        sending = false;
        btnSend.disabled = false;
        input.focus();
    }
}

form.addEventListener('submit', function (event) {
    event.preventDefault();
    sendMessage(input.value);
});

// Enter để gửi, Shift+Enter để xuống dòng
input.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        sendMessage(input.value);
    }
});

input.addEventListener('input', autosize);

suggest.querySelectorAll('.chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
        sendMessage(chip.textContent);
    });
});

/* ---------- Xóa cuộc trò chuyện ---------- */
document.getElementById('btnClear').addEventListener('click', async function () {
    if (!confirm('Bạn có chắc muốn xóa toàn bộ cuộc trò chuyện không?')) return;

    try {
        await api('/api/chat', 'DELETE');
        await loadHistory();
    } catch (err) {
        addMessage('error', err.message);
    }
});

/* ---------- Đăng xuất ---------- */
function logout() {
    if (confirm('Bạn có muốn đăng xuất không?')) {
        clearSession();
    }
}

loadHistory();