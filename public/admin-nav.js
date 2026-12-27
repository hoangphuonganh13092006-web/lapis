// Thêm nút "Quản trị" vào thanh menu bên trái, chỉ khi tài khoản là admin.
// Admin vẫn dùng web như người dùng bình thường; bấm "Quản trị" để vào khu vực quản trị.
// Việc chặn quyền thật sự nằm ở backend; đây chỉ là hiển thị nút.
(function () {
    var token = sessionStorage.getItem('baka_token');
    var nav = document.querySelector('.nav');
    if (!token || !nav) return;

    function show() {
        if (nav.querySelector('[data-admin-link]')) return;
        var a = document.createElement('a');
        a.href = 'admin.html';
        a.setAttribute('data-admin-link', '');
        a.innerHTML = '<span class="ico">🛡️</span><span>Quản trị</span>';
        nav.appendChild(a);
    }

    function hide() {
        var l = nav.querySelector('[data-admin-link]');
        if (l) l.remove();
    }

    // Hiện ngay theo lần kiểm tra trước, rồi xác nhận lại với server
    try { if (sessionStorage.getItem('baka_role') === 'admin') show(); } catch (e) { /* bỏ qua */ }

    fetch('/api/auth/me', { headers: { Authorization: 'Bearer ' + token } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) {
            if (!d) return;
            var role = d.role || 'user';
            try { sessionStorage.setItem('baka_role', role); } catch (e) { /* bỏ qua */ }
            if (role === 'admin') show(); else hide();
        })
        .catch(function () { /* không có mạng: giữ nguyên */ });
})();