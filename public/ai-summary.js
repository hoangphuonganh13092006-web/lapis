// BAKA - Tổng kết tháng / năm cho trang Chat AI.
// Tự chèn 2 nút vào thanh công cụ của trang ai.html, chỉ cần thêm: <script src="ai-summary.js"></script>
(function () {
    'use strict';

    // Nạp CSS
    if (!document.querySelector('link[href$="ai-summary.css"]')) {
        const l = document.createElement('link');
        l.rel = 'stylesheet';
        l.href = 'ai-summary.css';
        document.head.appendChild(l);
    }

    function getToken() {
        return sessionStorage.getItem('baka_token') || sessionStorage.getItem('baka_token');
    }

    async function api(path, options) {
        const res = await fetch('/api/summary' + path, Object.assign({
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() }
        }, options));
        let data = {};
        try { data = await res.json(); } catch (e) { /* bỏ qua */ }
        if (res.status === 401) {
            sessionStorage.removeItem('baka_token'); sessionStorage.removeItem('baka_user');
            sessionStorage.removeItem('baka_token'); sessionStorage.removeItem('baka_user');
            window.location.href = 'index.html';
            throw new Error('Phiên đăng nhập đã hết hạn.');
        }
        if (!res.ok) throw new Error(data.message || 'Có lỗi xảy ra, vui lòng thử lại.');
        return data;
    }

    function el(tag, cls, text) {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (text !== undefined) e.textContent = text;   // textContent: chống XSS
        return e;
    }

    if (!getToken()) return;

    /* ---------- Nút ---------- */
    const btnMonth = el('button', 'sum-btn', '📅 Tổng kết tháng');
    const btnYear = el('button', 'sum-btn', '🎉 Tổng kết năm');
    btnMonth.type = btnYear.type = 'button';

    const toolbar = document.querySelector('.chat-toolbar');
    if (toolbar) {
        const clear = toolbar.querySelector('#btnClear');
        toolbar.insertBefore(btnMonth, clear || null);
        toolbar.insertBefore(btnYear, clear || null);
    } else {
        const bar = el('div', 'sum-bar');
        bar.append(btnMonth, btnYear);
        const card = document.querySelector('.chat-card');
        if (card && card.parentNode) card.parentNode.insertBefore(bar, card);
        else document.body.prepend(bar);
    }

    /* ---------- Hộp thoại ---------- */
    const overlay = el('div', 'sum-overlay');
    const modal = el('div', 'sum-modal');
    const head = el('div', 'sum-head');
    const titleEl = el('h3', '', '');
    const select = el('select');
    const btnRefresh = el('button', '', '🔄 Tạo lại');
    const btnClose = el('button', 'sum-close', '✕');
    btnRefresh.type = btnClose.type = 'button';
    btnClose.setAttribute('aria-label', 'Đóng');
    head.append(titleEl, select, btnRefresh, btnClose);
    const body = el('div', 'sum-body');
    modal.append(head, body);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    let type = 'month';
    let periods = null;
    let seq = 0;               // chống kết quả cũ ghi đè kết quả mới

    function close() { overlay.classList.remove('open'); seq++; }
    btnClose.addEventListener('click', close);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

    function showState(text, cls, spinner) {
        body.replaceChildren();
        const d = el('div', 'sum-state' + (cls ? ' ' + cls : ''));
        if (spinner) d.appendChild(el('div', 'sum-spin'));
        d.appendChild(el('div', '', text));
        body.appendChild(d);
    }

    function labelOf(t, p) {
        if (t === 'month') return `Tháng ${parseInt(p.key.slice(5), 10)}/${p.key.slice(0, 4)}`;
        return 'Năm ' + p.key;
    }

    function fillSelect() {
        const list = type === 'month' ? periods.months : periods.years;
        select.replaceChildren();
        list.forEach(p => {
            const o = el('option', '', `${labelOf(type, p)}${p.saved ? ' ✓' : ''}`);
            o.value = p.key;
            select.appendChild(o);
        });
    }

    function render(r) {
        body.replaceChildren();
        const s = r.summary || {};
        if (s.title) body.appendChild(el('h3', 'sum-title', s.title));
        if (s.overview) body.appendChild(el('p', 'sum-overview', s.overview));

        (s.sections || []).forEach(sec => {
            const box = el('div', 'sum-sec');
            box.appendChild(el('h4', '', sec.heading || ''));
            if (Array.isArray(sec.items)) {
                const ul = el('ul');
                sec.items.forEach(i => ul.appendChild(el('li', '', i)));
                box.appendChild(ul);
            } else if (sec.text) {
                box.appendChild(el('p', '', sec.text));
            }
            body.appendChild(box);
        });

        if (s.closing) {
            const c = el('div', 'sum-closing');
            c.appendChild(el('h4', '', s.closingHeading || '💌 Lời nhắn từ lapis'));
            c.appendChild(el('p', '', s.closing));
            body.appendChild(c);
        }

        const meta = el('div', 'sum-meta');
        if (r.cached) meta.appendChild(el('span', 'sum-badge', 'Đã lưu sẵn'));
        meta.appendChild(document.createTextNode(
            `Dựa trên ${r.messages} tin nhắn của bạn. ` +
            'Chỉ riêng bạn xem được. Nội dung được lưu dạng mã hóa. lapis AI có thể sai sót, hãy xem đây như lời nhìn lại tham khảo.'
        ));
        body.appendChild(meta);
    }

    async function generate(refresh) {
        const my = ++seq;
        btnRefresh.disabled = true;
        select.disabled = true;
        showState('lapis đang đọc lại những cuộc trò chuyện của bạn...', '', true);
        try {
            const r = await api('', {
                method: 'POST',
                body: JSON.stringify({ type, key: select.value, refresh: !!refresh })
            });
            if (my !== seq) return;
            if (r.notEnough) {
                showState(r.message, '');
            } else {
                render(r);
                // đánh dấu ✓ cho kỳ vừa tạo
                const list = type === 'month' ? periods.months : periods.years;
                const p = list.find(x => x.key === select.value);
                if (p && !p.saved) { p.saved = true; const cur = select.value; fillSelect(); select.value = cur; }
            }
        } catch (e) {
            if (my !== seq) return;
            showState(e.message, 'err');
        } finally {
            if (my === seq) { btnRefresh.disabled = false; select.disabled = false; }
        }
    }

    async function open(t) {
        type = t;
        titleEl.textContent = t === 'month' ? '📅 Tổng kết tháng' : '🎉 Tổng kết năm';
        overlay.classList.add('open');
        select.disabled = true; btnRefresh.disabled = true;
        showState('Đang tải...', '', true);
        try {
            periods = await api('/periods');
        } catch (e) {
            showState(e.message, 'err');
            return;
        }
        fillSelect();
        generate(false);
    }

    btnMonth.addEventListener('click', () => open('month'));
    btnYear.addEventListener('click', () => open('year'));
    select.addEventListener('change', () => generate(false));
    btnRefresh.addEventListener('click', () => generate(true));
})();