/* =====================================================
   2. PHẢN HỒI
===================================================== */
let selectedThread = null;   // id cuộc trò chuyện đang mở
let lastMsgId = 0;           // để biết khi nào có tin mới
let searchTimer;

function renderSummary(c) {
    $('sumTotal').textContent = c.total;
    $('sumOpen').textContent = c.open;
    $('sumDone').textContent = c.done;
    $('sumWait').textContent = c.waiting;
}

// Tích / bỏ tích: đổi trạng thái đã xử lý ngay trong danh sách
async function toggleDone(t, checked, box) {
    box.disabled = true;
    try {
        await api('/api/admin/feedback/' + t.id + '/status', 'PUT', { status: checked ? 'done' : 'open' });
        if (t.id === selectedThread) {
            const data = await api('/api/admin/feedback/' + t.id);
            showThread(data, true);
        }
        loadFeedbackList();
    } catch (err) {
        box.checked = !checked;
        box.disabled = false;
        handleError(err);
    }
}

function renderThreadList(threads) {
    const list = $('fbList');
    list.innerHTML = '';

    if (threads.length === 0) {
        list.appendChild(el('div', 'ad-empty', 'Không có phản hồi nào.'));
        return;
    }

    threads.forEach(function (t) {
        const item = el('div', 'fb-item' + (t.id === selectedThread ? ' active' : ''));
        item.tabIndex = 0;
        item.setAttribute('role', 'button');

        const check = el('label', 'fb-check');
        check.title = 'Tích nếu đã xử lý xong';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = t.status === 'done';
        box.addEventListener('change', function () { toggleDone(t, box.checked, box); });
        check.addEventListener('click', function (e) { e.stopPropagation(); });
        check.appendChild(box);
        item.appendChild(check);

        const body = el('div', 'fb-body');

        const top = el('div', 'top');
        top.appendChild(el('span', 'name', userName(t)));
        top.appendChild(el('span', 'time', showTime(t.updatedAt)));
        body.appendChild(top);

        const who = t.lastSender === 'admin' ? 'Bạn: ' : '';
        body.appendChild(el('div', 'snippet', who + (t.lastContent || '')));

        const tags = el('div', 'tags');
        tags.appendChild(el('span', 'tag ' + t.status, t.status === 'done' ? 'Đã xử lý' : 'Chưa xử lý'));
        if (t.status === 'open' && t.lastSender === 'user') tags.appendChild(el('span', 'tag wait', 'Chờ trả lời'));
        body.appendChild(tags);
        item.appendChild(body);

        item.addEventListener('click', function () { openThread(t.id); });
        item.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && e.target === item) openThread(t.id);
        });
        list.appendChild(item);
    });
}

async function loadFeedbackList() {
    try {
        const params = new URLSearchParams({
            q: $('fbSearch').value.trim(),
            status: $('fbStatus').value
        });
        const data = await api('/api/admin/feedback?' + params.toString());
        renderThreadList(data.threads);
        renderSummary(data.counts);
    } catch (err) {
        handleError(err);
    }
}

function renderMessages(messages, keepScroll) {
    const box = $('fbMessages');
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.innerHTML = '';

    messages.forEach(function (m) {
        const div = el('div', 'fb-msg ' + m.sender);
        const who = m.sender === 'admin' ? 'Quản trị viên' : (m.sender === 'system' ? 'Hệ thống (tự động)' : 'Người dùng');
        div.appendChild(el('span', 'who', who));
        div.appendChild(document.createTextNode(m.content));
        div.appendChild(el('span', 'at', showTime(m.createdAt)));
        box.appendChild(div);
    });

    if (!keepScroll || nearBottom) box.scrollTop = box.scrollHeight;
}

function showThread(data, keepScroll) {
    const t = data.thread;
    $('fbEmpty').hidden = true;
    $('fbChat').hidden = false;
    $('fbWho').textContent = userName(t);
    $('fbEmail').textContent = t.email;

    const toggle = $('fbToggle');
    toggle.textContent = t.status === 'done' ? '↩ Mở lại (chưa xử lý)' : '✔ Đánh dấu đã xử lý';
    toggle.dataset.next = t.status === 'done' ? 'open' : 'done';

    renderMessages(data.messages, keepScroll);
    lastMsgId = data.messages.length ? data.messages[data.messages.length - 1].id : 0;
}

async function openThread(id) {
    selectedThread = id;
    try {
        const data = await api('/api/admin/feedback/' + id);
        showThread(data, false);
        $('fbInput').focus();
        loadFeedbackList();
    } catch (err) {
        handleError(err);
    }
}

$('fbToggle').addEventListener('click', async function () {
    if (!selectedThread) return;
    try {
        const r = await api('/api/admin/feedback/' + selectedThread + '/status', 'PUT', { status: this.dataset.next });
        toast(r.message);
        const data = await api('/api/admin/feedback/' + selectedThread);
        showThread(data, true);
        loadFeedbackList();
    } catch (err) {
        handleError(err);
    }
});

async function sendReply() {
    const input = $('fbInput');
    const text = input.value.trim();
    if (!text || !selectedThread) return;

    $('fbSend').disabled = true;
    try {
        const data = await api('/api/admin/feedback/' + selectedThread + '/reply', 'POST', { message: text });
        input.value = '';
        input.style.height = 'auto';
        showThread(data, false);
        loadFeedbackList();
    } catch (err) {
        handleError(err);
    } finally {
        $('fbSend').disabled = false;
        input.focus();
    }
}

$('fbForm').addEventListener('submit', function (e) { e.preventDefault(); sendReply(); });

$('fbInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        sendReply();
    }
});

$('fbInput').addEventListener('input', function () {
    this.style.height = 'auto';
    this.style.height = Math.min(this.scrollHeight, 120) + 'px';
});

$('fbSearch').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(loadFeedbackList, 300);
});
$('fbStatus').addEventListener('change', loadFeedbackList);


/* =====================================================
   TỰ CẬP NHẬT (cho cảm giác nhắn tin qua lại)
===================================================== */
setInterval(async function () {
    if (document.hidden) return;

    loadFeedbackList();

    if (selectedThread) {
        try {
            const data = await api('/api/admin/feedback/' + selectedThread);
            const last = data.messages.length ? data.messages[data.messages.length - 1].id : 0;
            if (last !== lastMsgId) showThread(data, true);
        } catch (e) { /* bỏ qua lỗi tạm thời */ }
    }
}, 8000);

loadFeedbackList();