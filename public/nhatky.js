const MOODS = [
    { id: "great", emoji: "😄", label: "Rất vui",     color: "#FFD58A" },
    { id: "happy", emoji: "😊", label: "Vui",         color: "#9BE3B5" },
    { id: "calm",  emoji: "😐", label: "Bình thường", color: "#8ECDF5" },
    { id: "tired", emoji: "😴", label: "Mệt mỏi",     color: "#C3B1F5" },
    { id: "sad",   emoji: "😢", label: "Buồn",        color: "#8EA2F7" },
    { id: "angry", emoji: "😠", label: "Tức giận",    color: "#FF8FAB" }
];

let currentMoodObj = MOODS[0];
let editingId = null;
let loadedEntries = [];   // danh sách bài đang hiển thị (lấy từ server)
let renderCounter = 0;    // để bỏ qua kết quả tìm kiếm cũ khi gõ nhanh

// Chưa đăng nhập thì đưa về trang đăng nhập
if (!sessionStorage.getItem('baka_token')) {
    window.location.href = 'index.html';
}

/* ---------- Gọi API (tự gắn token) ---------- */
async function api(url, method = 'GET', body) {
    const token = sessionStorage.getItem('baka_token');

    const res = await fetch(url, {
        method,
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + token
        },
        body: body ? JSON.stringify(body) : undefined
    });

    let data = {};
    try { data = await res.json(); } catch (e) { /* không có nội dung */ }

    if (res.status === 401) {
        sessionStorage.removeItem('baka_token');
        sessionStorage.removeItem('baka_user');
        window.location.href = 'index.html';
        throw new Error(data.message || 'Hết phiên đăng nhập.');
    }
    if (!res.ok) {
        throw new Error(data.message || 'Có lỗi xảy ra.');
    }
    return data;
}

// Ngày hôm nay theo giờ máy người dùng, dạng YYYY-MM-DD
function localDateIso() {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
}

function renderMoodButtons() {
    const container = document.getElementById('mood-selector');
    container.innerHTML = MOODS.map(m => {
        const isSelected = m.id === currentMoodObj.id;
        const activeStyle = isSelected
            ? `background-color: ${m.color}40; border-color: ${m.color}; font-weight: bold;`
            : '';

        return `
            <button type="button"
                    class="mood-btn ${isSelected ? 'active' : ''}"
                    style="${activeStyle}"
                    onclick="selectMood('${m.id}')">
                ${m.emoji} ${m.label}
            </button>
        `;
    }).join('');
}

function selectMood(moodId) {
    const found = MOODS.find(m => m.id === moodId);
    if (found) {
        currentMoodObj = found;
        renderMoodButtons();
    }
}

function openNewEditor() {
    editingId = null;
    resetForm();
    currentMoodObj = MOODS[0];
    renderMoodButtons();
    document.getElementById('form-heading').innerText = "✏️ Viết nhật kí mới";
    document.getElementById('btn-submit-entry').innerText = "Lưu nhật kí";
    document.getElementById('editorCard').classList.add('open');
}

function closeEditor() {
    editingId = null;
    resetForm();
    const card = document.getElementById('editorCard');
    card.classList.remove('open', 'fullscreen');
    document.getElementById('btnFullscreen').innerText = "⛶ Phóng to";
}

function toggleFullscreen() {
    const card = document.getElementById('editorCard');
    const btn = document.getElementById('btnFullscreen');
    card.classList.toggle('fullscreen');
    btn.innerText = card.classList.contains('fullscreen') ? "🗗 Thu nhỏ" : "⛶ Phóng to";
}

async function saveEntry() {
    const title = document.getElementById('entry-title').value.trim();
    const content = document.getElementById('entry-content').value.trim();

    if (!title || !content) {
        alert("Vui lòng nhập đầy đủ tiêu đề và nội dung!");
        return;
    }

    const btn = document.getElementById('btn-submit-entry');
    btn.disabled = true;

    try {
        const body = { title, content, mood: currentMoodObj.id };

        if (editingId !== null) {
            await api('/api/diary/' + editingId, 'PUT', body);
            alert("Đã cập nhật nhật kí!");
        } else {
            body.entryDate = localDateIso();
            await api('/api/diary', 'POST', body);
            alert("Đã lưu nhật kí mới!");
        }

        closeEditor();
        await renderEntries();
    } catch (err) {
        alert(err.message);
    } finally {
        btn.disabled = false;
    }
}

function startEdit(id) {
    const target = loadedEntries.find(item => item.id === id);
    if (!target) return;

    editingId = id;
    document.getElementById('entry-title').value = target.title || '';
    document.getElementById('entry-content').value = target.content || '';

    currentMoodObj = MOODS.find(m => m.id === target.mood) || MOODS[0];
    renderMoodButtons();

    document.getElementById('form-heading').innerText = "📝 Sửa nhật kí";
    document.getElementById('btn-submit-entry').innerText = "Lưu thay đổi";
    document.getElementById('editorCard').classList.add('open');

    window.scrollTo({ top: 0, behavior: 'smooth' });
}

function resetForm() {
    document.getElementById('entry-title').value = '';
    document.getElementById('entry-content').value = '';
}

function clearFilter() {
    document.getElementById('filter-search').value = '';
    document.getElementById('filter-date').value = '';
    renderEntries();
}

async function renderEntries() {
    const container = document.getElementById('entries-container');
    const keyword = document.getElementById('filter-search').value.trim();
    const filterDate = document.getElementById('filter-date').value;

    const thuTu = ++renderCounter;

    const params = new URLSearchParams();
    if (keyword) params.set('search', keyword);
    if (filterDate) params.set('date', filterDate);

    let entries;
    try {
        const data = await api('/api/diary?' + params.toString());
        entries = data.entries;
    } catch (err) {
        if (thuTu === renderCounter) {
            container.innerHTML = '<div class="empty-state">Không tải được nhật kí: ' + escapeHtml(err.message) + '</div>';
        }
        return;
    }

    // Có lần tìm mới hơn rồi thì bỏ kết quả này
    if (thuTu !== renderCounter) return;

    loadedEntries = entries;

    if (entries.length === 0) {
        container.innerHTML = '<div class="empty-state">Không tìm thấy trang nhật kí nào phù hợp.</div>';
        return;
    }

    container.innerHTML = entries.map(entry => {
        const mood = MOODS.find(m => m.id === entry.mood);
        const moodTag = mood
            ? `<span class="entry-mood-tag" style="background-color: ${mood.color}45; color: #49364f; border: 1px solid ${mood.color};">
                   ${mood.emoji} ${mood.label}
               </span>`
            : '';

        return `
            <div class="entry-item">
                <div class="entry-top">
                    <span class="entry-title">${escapeHtml(entry.title)}</span>
                    ${moodTag}
                </div>
                <div class="entry-date">
                    🗓️ ${escapeHtml(entry.displayDate)} ${entry.lastEdited ? `(Đã sửa: ${escapeHtml(entry.lastEdited)})` : ''}
                </div>
                <div class="entry-content">${escapeHtml(entry.content)}</div>
                <div class="entry-tools">
                    <button class="btn-edit" onclick="startEdit(${entry.id})">✏️ Sửa lại</button>
                    <button class="btn-delete" onclick="deleteEntry(${entry.id})">🗑️ Xóa</button>
                </div>
            </div>
        `;
    }).join('');
}

async function deleteEntry(id) {
    if (!confirm("Bạn có chắc muốn xóa nhật kí này không?")) return;

    try {
        await api('/api/diary/' + id, 'DELETE');
        if (editingId === id) closeEditor();
        await renderEntries();
    } catch (err) {
        alert(err.message);
    }
}

function escapeHtml(text) {
    return String(text == null ? '' : text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
}

function logout() {
    if (confirm("Bạn có muốn đăng xuất không?")) {
        sessionStorage.removeItem('baka_token');
        sessionStorage.removeItem('baka_user');
        window.location.href = "index.html";
    }
}

/* ---------- Khởi động: nhận thông tin từ trang chủ qua địa chỉ ----------
   nhatky.html?mood=happy      -> mở khung viết mới, chọn sẵn cảm xúc
   nhatky.html?new=1&title=... -> mở khung viết mới, điền sẵn tiêu đề
   nhatky.html?edit=12         -> mở bài số 12 để sửa
   nhatky.html?date=2026-11-16 -> lọc danh sách theo ngày
*/
(async function init() {
    renderMoodButtons();

    const params = new URLSearchParams(window.location.search);
    const dateParam = params.get('date');
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
        document.getElementById('filter-date').value = dateParam;
    }

    await renderEntries();

    const editId = parseInt(params.get('edit'), 10);
    const moodId = params.get('mood');
    const title = params.get('title');

    if (!isNaN(editId)) {
        startEdit(editId);
    } else if (params.has('new') || moodId || title) {
        openNewEditor();
        if (moodId) selectMood(moodId);
        if (title) document.getElementById('entry-title').value = title.slice(0, 255);
        document.getElementById('entry-content').focus();
    }

    // Xóa phần ?... khỏi thanh địa chỉ để tải lại trang không mở lại khung viết
    if (window.location.search) {
        history.replaceState(null, '', window.location.pathname);
    }
})();