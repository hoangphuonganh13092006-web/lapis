/* =====================================================
   1. THỐNG KÊ
===================================================== */
function statCard(label, value, sub) {
    const d = el('div', 'ad-stat');
    d.appendChild(el('div', 'lb', label));
    d.appendChild(el('div', 'vl', String(value)));
    if (sub) d.appendChild(el('div', 'sb', sub));
    return d;
}

function localDate(offset) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

async function loadStats() {
    try {
        const data = await api('/api/admin/stats');
        const t = data.totals;

        const stats = $('adStats');
        stats.innerHTML = '';
        stats.appendChild(statCard('👥 Người dùng', t.users, t.admins + ' quản trị viên'));
        stats.appendChild(statCard('📖 Bài nhật ký', t.entries, t.entries7 + ' bài trong 7 ngày'));
        stats.appendChild(statCard('🔥 Hoạt động 7 ngày', t.active7, 'người đã viết nhật ký'));
        stats.appendChild(statCard('😊 Lượt ghi cảm xúc', t.moods));
        stats.appendChild(statCard('💬 Tin nhắn với AI', t.chats));
        stats.appendChild(statCard('📮 Phản hồi chưa xử lý', data.feedback.open, data.feedback.done + ' đã xử lý'));

        // Cột 7 ngày
        const byDate = {};
        data.perDay.forEach(function (r) { byDate[r.date] = r.n; });
        const days = [];
        for (let i = 6; i >= 0; i--) days.push(localDate(-i));
        const max = Math.max(1, ...days.map(function (d) { return byDate[d] || 0; }));

        const bars = $('adPerDay');
        bars.innerHTML = '';
        days.forEach(function (d) {
            const n = byDate[d] || 0;
            const bar = el('div', 'ad-bar');
            bar.appendChild(el('div', 'num', String(n)));
            const col = el('div', 'col');
            col.style.height = Math.round((n / max) * 130) + 'px';
            bar.appendChild(col);
            bar.appendChild(el('div', 'dl', d.slice(8, 10) + '/' + d.slice(5, 7)));
            bars.appendChild(bar);
        });

        // Cảm xúc
        const moodBox = $('adMoods');
        moodBox.innerHTML = '';
        const count = {};
        data.moods.forEach(function (m) { count[m.mood] = m.n; });
        const maxMood = Math.max(1, ...MOODS.map(function (m) { return count[m.id] || 0; }));
        if (data.moods.length === 0) moodBox.appendChild(el('div', 'ad-empty', 'Chưa có dữ liệu cảm xúc.'));
        else MOODS.forEach(function (m) {
            const n = count[m.id] || 0;
            const row = el('div', 'ad-mood');
            row.appendChild(el('span', '', m.emoji + ' ' + m.label));
            const track = el('div', 'track');
            const fill = el('div', 'fill');
            fill.style.width = (n / maxMood * 100) + '%';
            fill.style.background = m.color;
            track.appendChild(fill);
            row.appendChild(track);
            row.appendChild(el('span', 'n', String(n)));
            moodBox.appendChild(row);
        });

        // Top người dùng
        const top = $('adTop');
        top.innerHTML = '';
        if (data.topUsers.length === 0) top.appendChild(el('div', 'ad-empty', 'Chưa có bài nhật ký nào.'));
        data.topUsers.forEach(function (u, i) {
            const row = el('div', 'ad-top-item');
            const left = el('div');
            left.appendChild(el('span', '', (i + 1) + '. ' + userName(u)));
            left.appendChild(el('small', '', u.email));
            row.appendChild(left);
            row.appendChild(el('strong', '', u.entries + ' bài'));
            top.appendChild(row);
        });

    } catch (err) {
        handleError(err);
    }
}


/* =====================================================
   3. NGƯỜI DÙNG
===================================================== */
let userTimer;
const myId = (function () {
    try { return JSON.parse(sessionStorage.getItem('baka_user')).id; } catch (e) { return null; }
})();

async function loadUsers() {
    try {
        const data = await api('/api/admin/users?q=' + encodeURIComponent($('userSearch').value.trim()));
        const body = $('userRows');
        body.innerHTML = '';

        if (data.users.length === 0) {
            const tr = el('tr');
            const td = el('td', 'ad-empty', 'Không tìm thấy người dùng.');
            td.colSpan = 5;
            tr.appendChild(td);
            body.appendChild(tr);
            return;
        }

        data.users.forEach(function (u) {
            const tr = el('tr');
            tr.appendChild(el('td', '', u.displayName || '–'));
            tr.appendChild(el('td', '', u.email));
            tr.appendChild(el('td', '', String(u.entries)));

            const tdRole = el('td');
            tdRole.appendChild(el('span', 'tag ' + (u.role === 'admin' ? 'role-admin' : 'role-user'),
                u.role === 'admin' ? 'Admin' : 'Người dùng'));
            tr.appendChild(tdRole);

            const tdAct = el('td');
            if (u.id !== myId) {
                const b = el('button', 'btn-small', u.role === 'admin' ? 'Thu hồi quyền admin' : 'Cấp quyền admin');
                b.type = 'button';
                b.addEventListener('click', async function () {
                    const toAdmin = u.role !== 'admin';
                    if (!confirm((toAdmin ? 'Cấp quyền admin cho ' : 'Thu hồi quyền admin của ') + u.email + '?')) return;
                    try {
                        const r = await api('/api/admin/users/' + u.id + '/role', 'PUT', { role: toAdmin ? 'admin' : 'user' });
                        toast(r.message);
                        loadUsers();
                    } catch (err) {
                        toast(err.message, 'error');
                    }
                });
                tdAct.appendChild(b);
            } else {
                tdAct.appendChild(el('small', '', '(bạn)'));
            }
            tr.appendChild(tdAct);
            body.appendChild(tr);
        });
    } catch (err) {
        handleError(err);
    }
}

$('userSearch').addEventListener('input', function () {
    clearTimeout(userTimer);
    userTimer = setTimeout(loadUsers, 300);
});


loadStats();
loadUsers();