/* =========================================================
   lapis – Trang Thống kê
   Dữ liệu lấy từ server (SQL Server) qua API: GET /api/stats/moods
   Định dạng: { "2026-11-08": { "mood": "happy", "text": "..." }, ... }
   ========================================================= */

const MOODS = [
  { id: "great", emoji: "😄", label: "Rất vui",     color: "#FFD58A" },
  { id: "happy", emoji: "😊", label: "Vui",         color: "#9BE3B5" },
  { id: "calm",  emoji: "😐", label: "Bình thường", color: "#8ECDF5" },
  { id: "tired", emoji: "😴", label: "Mệt mỏi",     color: "#C3B1F5" },
  { id: "sad",   emoji: "😢", label: "Buồn",        color: "#8EA2F7" },
  { id: "angry", emoji: "😠", label: "Tức giận",    color: "#FF8FAB" },
];
const MOOD_MAP = Object.fromEntries(MOODS.map(m => [m.id, m]));

const state = {
  entries: {},
  viewYear: new Date().getFullYear(),
  viewMonth: new Date().getMonth(), // 0-11
  scope: "month",                   // "month" | "all" phạm vi xem dữ liệu
  selected: null,
};

// Chưa đăng nhập thì đưa về trang đăng nhập
if (!sessionStorage.getItem("baka_token")) {
  window.location.href = "index.html";
}

/* ---------- Tiện ích ngày tháng ---------- */
const pad = n => String(n).padStart(2, "0");
const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayKey = () => {
  const t = new Date();
  return keyOf(t.getFullYear(), t.getMonth(), t.getDate());
};
// Đổi "YYYY-MM-DD" thành số ngày (không bị lệch múi giờ) để so sánh liên tiếp
const dayNumber = key => {
  const [y, m, d] = key.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);// 1 ngày đại diện cho 1 số để tính chuỗi
};
const fmtDate = key => {
  const [y, m, d] = key.split("-");
  return `${d}/${m}/${y}`;
};

/* ---------- Dữ liệu (lấy từ server) ---------- */
function clearSessionAndGoLogin() {
  sessionStorage.removeItem("baka_token");
  sessionStorage.removeItem("baka_user");
  window.location.href = "index.html";
}

async function loadEntries() {
  const note = document.getElementById("dayDetail");
  try {
    const res = await fetch("/api/stats/moods", {
      headers: { Authorization: "Bearer " + sessionStorage.getItem("baka_token") },
    });// gửi backend kèm token

    if (res.status === 401) {
      clearSessionAndGoLogin();
      return;
    }
    if (!res.ok) throw new Error("HTTP " + res.status);

    const data = await res.json();// chuyển json thành object
    state.entries = data.entries || {};
  } catch (e) {
    state.entries = {};
    if (note) note.textContent = "Không tải được dữ liệu thống kê. Hãy kiểm tra server rồi tải lại trang.";
  }
}

/* ---------- Tính chuỗi ngày ---------- */
function computeStreaks(entries) {
  const keys = Object.keys(entries).sort();// xếp key theo thứ tự tăng dần
  if (!keys.length) return { total: 0, current: 0, longest: 0, longestRange: null, currentRange: null };

  // Chuỗi dài nhất
  let longest = 1, run = 1, runStart = keys[0];
  let best = { start: keys[0], end: keys[0], len: 1 };
  for (let i = 1; i < keys.length; i++) {
    if (dayNumber(keys[i]) - dayNumber(keys[i - 1]) === 1) {
      run++;
    } else {
      run = 1;
      runStart = keys[i];
    }
    if (run > best.len) best = { start: runStart, end: keys[i], len: run };
  }
  longest = best.len;

  // Chuỗi hiện tại: tính ngược từ hôm nay (nếu hôm nay chưa viết thì tính từ hôm qua)
  const set = new Set(keys.map(dayNumber));// chuyển thành mãng mới với 1 ngày ứng vs 1 số
  const today = dayNumber(todayKey());
  let cursor = set.has(today) ? today : today - 1;// xem hnay đã ghi chưa chưa ghi thì tính từ hqua
  let current = 0;
  const end = cursor;
  while (set.has(cursor)) { current++; cursor--; }
  const currentRange = current ? { start: cursor + 1, end } : null;// ngày bắt đầu và kết chuỗi nếu current >0 khoong thì để null

  return { total: keys.length, current, longest, longestRange: best, currentRange };
}
// trả về ngày cũ * 86400k
const fromDayNumber = n => {
  const d = new Date(n * 86400000);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};

/* ---------- Vẽ thẻ số liệu ---------- */
function renderStats() {// gán giá trị cho thẻ html
  const s = computeStreaks(state.entries);
  document.getElementById("statTotal").textContent = s.total;
  document.getElementById("statCurrent").textContent = s.current;
  document.getElementById("statLongest").textContent = s.longest;

  // Số ngày ghi trong tháng đang xem
  const prefix = `${state.viewYear}-${pad(state.viewMonth + 1)}-`;// pad là hàm thêm số 0 đằng trước nếu chỉ có 1 số +1 vì js bắt đầu tháng đầu là 0
  const inMonth = Object.keys(state.entries).filter(k => k.startsWith(prefix)).length;//lấy key của obj trả về mảng bắt đầu là prefix
  document.getElementById("statTotalSub").textContent =
    `Tháng ${state.viewMonth + 1}/${state.viewYear}: ${inMonth} ngày`;
// hiện thời gian bắt đầu tới ngày chuỗi hiện tại
  document.getElementById("statCurrentSub").textContent = s.currentRange
    ? `${fromDayNumber(s.currentRange.start)} → ${fromDayNumber(s.currentRange.end)}`
    : "Hãy viết nhật kí hôm nay để bắt đầu chuỗi mới!";
// hiện thời gian bắt đầu và kết thúc chuỗi dài nhất
  document.getElementById("statLongestSub").textContent = s.longest
    ? `${fmtDate(s.longestRange.start)} → ${fmtDate(s.longestRange.end)}`
    : "";
}

/* ---------- Lịch cảm xúc ---------- */
const MONTH_NAMES = ["Tháng 1","Tháng 2","Tháng 3","Tháng 4","Tháng 5","Tháng 6",
                     "Tháng 7","Tháng 8","Tháng 9","Tháng 10","Tháng 11","Tháng 12"];

function renderCalendar() {
  const { viewYear: y, viewMonth: m } = state;
  const cal = document.getElementById("calendar");
  cal.innerHTML = "";// gán nội dung rỗng
  document.getElementById("monthLabel").textContent = `${MONTH_NAMES[m]}, ${y}`;

  const offset = (new Date(y, m, 1).getDay() + 6) % 7; // Tuần bắt đầu từ Thứ 2 kiểu trừ khoảng trắng trước ngày đầu tiên của tháng
  const daysInMonth = new Date(y, m + 1, 0).getDate();// lùi về ngày cuối cùng của tháng trước đó lấy số ngày của tháng
  const today = todayKey();

  for (let i = 0; i < offset; i++) {// tạo vòng lặp tạo cột trống trước ngày đầu tiên của tháng
    const e = document.createElement("div");
    e.className = "cell empty";
    cal.appendChild(e);// thêm  ô trống vào lịch
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const key = keyOf(y, m, d);
    const entry = state.entries[key];
    const mood = entry && MOOD_MAP[entry.mood];

    const cell = document.createElement("div");
    cell.className = "cell";
    if (key === today) cell.classList.add("today");
    if (key > today) cell.classList.add("future");
    if (key === state.selected) cell.classList.add("selected");
// thêm thứ
    const num = document.createElement("span");
    num.className = "num";
    num.textContent = d;
    cell.appendChild(num);

    if (mood) {
      cell.classList.add("has");// thêm class has vsof ô ngày
      cell.appendChild(document.createTextNode(mood.emoji));// tạo văn bản chứa emo
      cell.title = `${fmtDate(key)} – ${mood.label}`;
      // hiển thị ngày đc chọn
      cell.addEventListener("click", () => {
        state.selected = key;
        // vẽ lại khi chọn 1 cái mới
        renderCalendar();
        renderDayDetail();
      });
    }
    cal.appendChild(cell); // không có mood add cell trống
  }

  // Không cho đi tới tháng tương lai
  const now = new Date();
  document.getElementById("nextMonth").disabled =
    y > now.getFullYear() || (y === now.getFullYear() && m >= now.getMonth());
}
// chi tiết nk từng ngày
function renderDayDetail() {
  const box = document.getElementById("dayDetail");
  const entry = state.selected && state.entries[state.selected];
  if (!entry) {
    box.textContent = "Chọn một ngày có biểu tượng cảm xúc để xem chi tiết.";
    return;
  }
  const mood = MOOD_MAP[entry.mood];
  box.innerHTML = "";
  const title = document.createElement("strong");
  title.textContent = `${fmtDate(state.selected)} · ${mood.emoji} ${mood.label}`;
  box.appendChild(title);
  if (entry.text) {
    const p = document.createElement("div");
    p.textContent = entry.text; // textContent để tránh chèn HTML
    box.appendChild(p); // chèn nk text
  }
}

/* ---------- Biểu đồ cảm xúc ---------- */
function moodCounts() {
  const counts = Object.fromEntries(MOODS.map(m => [m.id, 0]));// mảng-> object
  const prefix = `${state.viewYear}-${pad(state.viewMonth + 1)}-`;// tháng năm thống kê
  for (const [key, entry] of Object.entries(state.entries)) {
    if (state.scope === "month" && !key.startsWith(prefix)) continue;
    if (counts[entry.mood] !== undefined) counts[entry.mood]++;
  }
  return counts;
}
// biểu đồ
function renderCharts() {
  // Cập nhật tiêu đề nút theo tháng đang xem
  document.querySelector('[data-scope="month"]').textContent =
    `Tháng ${state.viewMonth + 1}/${state.viewYear}`;// thay cái nút tháng này bằng tháng năm hiện tại

  const counts = moodCounts();
  const total = Object.values(counts).reduce((a, b) => a + b, 0);// tổng cảm xúc 0 là khởi tạo của a

  // --- Biểu đồ tròn (donut) ---
  const svg = document.getElementById("donut");
  const R = 70, C = 2 * Math.PI * R;// kích thước hinh tron
  svg.innerHTML = `<circle cx="100" cy="100" r="${R}" fill="none" stroke="#f1e5f8" stroke-width="28"/>`;// hình tròn trống

  if (total) {
    let offset = 0;// đoạn bắt đầu là đg trên hình tròn
    MOODS.forEach(m => {
      const v = counts[m.id];
      if (!v) return;
      const len = (v / total) * C;// độ dài đoạn cảm x
      const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      c.setAttribute("cx", 100); c.setAttribute("cy", 100); c.setAttribute("r", R);
      c.setAttribute("fill", "none");//k tô bên trong
      c.setAttribute("stroke", m.color);//màu đg viền
      c.setAttribute("stroke-width", 28);// độ dày
      c.setAttribute("stroke-dasharray", `${len} ${C - len}`);// kiểu vẽ 1 phần đuòeng tròn thôi k vẽ vẽ len bỏ trống c-len
      c.setAttribute("stroke-dashoffset", -offset);// điểm bắt đầu vẽ
      c.setAttribute("transform", "rotate(-90 100 100)");// xoay hình tròn 
      const t = document.createElementNS("http://www.w3.org/2000/svg", "title");
      t.textContent = `${m.label}: ${v} ngày (${Math.round(v / total * 100)}%)`;// tạo nội dung khi di chuột vào
      c.appendChild(t);
      svg.appendChild(c);
      offset += len;
    });
  }
  svg.insertAdjacentHTML("beforeend",
    `<text x="100" y="98" font-size="30" font-weight="800">${total}</text>
     <text x="100" y="118" font-size="11" style="fill:#8c7fa3">ngày ghi</text>`);// chèn giữa hình tròn số ngày ghi

  // --- Chú thích ---
  const legend = document.getElementById("legend");
  legend.innerHTML = "";
  MOODS.forEach(m => {
    const pct = total ? Math.round(counts[m.id] / total * 100) : 0;// làm tròn
    const item = document.createElement("div");
    item.className = "legend-item";
    item.innerHTML = `<span class="dot" style="background:${m.color}"></span>
                      <span>${m.emoji} ${m.label}</span><b>${pct}%</b>`;
    legend.appendChild(item);
  });

  // --- Biểu đồ cột ngang ---
  const bars = document.getElementById("bars");
  bars.innerHTML = "";
  if (!total) {
    bars.innerHTML = `<div class="empty-note">Chưa có dữ liệu cảm xúc ${state.scope === "month" ? "trong tháng này" : ""}.</div>`;
    return;
  }
  const max = Math.max(...Object.values(counts));
  MOODS.forEach(m => {
    const row = document.createElement("div");
    row.className = "bar-row";
    row.innerHTML = `<span>${m.emoji} ${m.label}</span>
      <div class="bar-track"><div class="bar-fill" style="background:${m.color}"></div></div>
      <span class="count">${counts[m.id]}</span>`;
    bars.appendChild(row);
    const fill = row.querySelector(".bar-fill");
    requestAnimationFrame(() => { fill.style.width = (counts[m.id] / max * 100) + "%"; });
  // so với max k so với tổng
  });
}

/* ---------- Vẽ lại toàn bộ ---------- */
function renderAll() {
  renderStats();
  renderCalendar();
  renderDayDetail();
  renderCharts();
}

/* ---------- Sự kiện ---------- */
document.getElementById("prevMonth").addEventListener("click", () => {
  state.viewMonth--;
  if (state.viewMonth < 0) { state.viewMonth = 11; state.viewYear--; }
  state.selected = null;
  renderAll();
});
document.getElementById("nextMonth").addEventListener("click", () => {
  state.viewMonth++;
  if (state.viewMonth > 11) { state.viewMonth = 0; state.viewYear++; }
  state.selected = null;
  renderAll();
});
// chuyển phạm vi thống kê
document.getElementById("scopeSwitch").addEventListener("click", e => {
  const btn = e.target.closest(".seg");
  if (!btn) return;
  state.scope = btn.dataset.scope;
  document.querySelectorAll(".seg").forEach(b => b.classList.toggle("active", b === btn));
  renderCharts();
});

// Dữ liệu giờ nằm trong database nên bỏ 2 nút "dữ liệu mẫu" và "xóa dữ liệu" (nếu trang còn)
document.getElementById("btnSeed")?.remove();
document.getElementById("btnClear")?.remove();

document.getElementById("btnLogout")?.addEventListener("click", () => {
  if (confirm("Bạn có chắc muốn đăng xuất?")) {
    clearSessionAndGoLogin();
  }
});

/* ---------- Khởi động ---------- */
renderAll(); // vẽ khung trống trước cho trang không bị trắng
loadEntries().then(renderAll);