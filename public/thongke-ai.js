/* =========================================================
   
   - Đọc khoảng thời gian đang xem từ biến `state` của thongke.js (scope, viewYear, viewMonth).
   - Chỉ gửi lên server KHOẢNG THỜI GIAN. Server tự lấy ngày, cảm xúc, tiêu đề của người đang đăng nhập.
   - Chỉ gọi AI khi người dùng bấm nút.
   ========================================================= */
(function () {
  "use strict";

  // Lấy token ở nơi trang đang lưu local
  function getToken() {
    try { return sessionStorage.getItem("baka_token") || sessionStorage.getItem("baka_token"); }
    catch (e) { return null; }
  }
  function clearToken() {
    try {
      ["baka_token", "baka_user"].forEach(k => { sessionStorage.removeItem(k); sessionStorage.removeItem(k); });
    } catch (e) { /* bỏ qua */ }
  }

  if (!getToken()) {
    console.log("[Lapis AI] Chưa có token đăng nhập nên chưa hiện khung phân tích.");
    return; // thongke.js sẽ đưa về trang đăng nhập
  }

  // Tự nạp file CSS riêng (không cần sửa thongke.html thêm một dòng nào nữa)
  if (!document.querySelector('link[href*="thongke-ai.css"]')) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "thongke-ai.css";
    document.head.appendChild(link);
  }

  const MOOD_COLORS = {
    great: "#FFD58A", happy: "#9BE3B5", calm: "#8ECDF5",
    tired: "#C3B1F5", sad: "#8EA2F7", angry: "#FF8FAB",
  };
  const MOOD_EMOJI = {
    great: "😄", happy: "😊", calm: "😐", tired: "😴", sad: "😢", angry: "😠",
  };

  const HINT = "Bấm \"Phân tích cảm xúc\" để Lapis AI cùng bạn nhìn lại khoảng thời gian này. " +
               "Chỉ ngày, cảm xúc và tiêu đề nhật ký được dùng, nội dung chi tiết bài viết sẽ không được gửi đi.";

  /* ---------- Dựng khung giao diện ---------- */
  function el(tag, className, text) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  const section = el("section", "ai-ins");
  section.id = "aiInsight";

  const head = el("div", "ai-ins-head");
  const titleBox = el("div");
  titleBox.appendChild(el("p", "ai-ins-kicker", "AI phân tích – nhìn lại hành trình của bạn"));
  titleBox.appendChild(el("h2", "", "Lapis AI – Cùng bạn nhìn lại "));
  titleBox.appendChild(el("p", "", "Một chút nhìn lại để hiểu bản thân hơn"));
  head.appendChild(titleBox);

  const btn = el("button", "ai-ins-btn", "✨ Phân tích cảm xúc");
  btn.type = "button";
  head.appendChild(btn);
  section.appendChild(head);

  const rangeLine = el("div", "ai-ins-range");
  section.appendChild(rangeLine);

  const body = el("div", "ai-ins-body");
  section.appendChild(body);

  // Gắn vào cuối vùng nội dung chính của trang
  const host = document.querySelector(".main-content") || document.querySelector("main") || document.body;
  host.appendChild(section);

  /* ---------- Khoảng thời gian đang xem ---------- */
  function currentRange() {
    // `state` là biến của thongke.js
    const s = (typeof state !== "undefined") ? state : null;
    if (s && s.scope === "all") return { scope: "all", label: "Toàn bộ thời gian" };
    const year = s ? s.viewYear : new Date().getFullYear();
    const month = s ? s.viewMonth + 1 : new Date().getMonth() + 1;
    return { scope: "month", year, month, label: `Tháng ${month}/${year}` };
  }

  function showHint() {
    const r = currentRange();
    rangeLine.textContent = "";
    rangeLine.appendChild(document.createTextNode("Khoảng thời gian phân tích: "));
    rangeLine.appendChild(el("b", "", r.label));
    body.innerHTML = "";
    body.appendChild(el("div", "ai-ins-note", HINT));
  }

  /* ---------- Trạng thái ---------- */
  function showLoading() {
    body.innerHTML = "";
    const box = el("div", "ai-ins-loading");
    const dots = el("div", "ai-ins-dots");
    dots.innerHTML = "<span></span><span></span><span></span>";
    box.appendChild(dots);
    box.appendChild(el("span", "", "lapis AI đang đọc lại hành trình của bạn..."));
    body.appendChild(box);
  }

  function showNote(text, type) {
    body.innerHTML = "";
    body.appendChild(el("div", "ai-ins-note " + (type || ""), text));
  }

  /* ---------- Hiển thị kết quả ---------- */
  function block(title, className) {
    const b = el("div", "ai-ins-block" + (className ? " " + className : ""));
    b.appendChild(el("h3", "", title));
    return b;
  }

  function renderResult(data) {
    body.innerHTML = "";
    const wrap = el("div", "ai-ins-result");

    // 1. Tổng quan cảm xúc
    const overview = block("📊 Tổng quan cảm xúc");
    const chips = el("div", "ai-ins-chips");
    (data.counts || []).forEach(c => {
      const chip = el("span", "ai-ins-chip", `${MOOD_EMOJI[c.id] || ""} ${c.label}: ${c.count} ngày`);
      const color = MOOD_COLORS[c.id] || "#ebd4f5";
      chip.style.background = color + "55";
      chip.style.borderColor = color;
      chips.appendChild(chip);
    });
    overview.appendChild(chips);
    overview.appendChild(el("p", "", `${data.range} · ${data.days} ngày có ghi cảm xúc.`));
    if (data.ai.overview) overview.appendChild(el("p", "", data.ai.overview));
    wrap.appendChild(overview);

    // 2. Những cảm xúc nổi bật
    if (data.ai.highlights && data.ai.highlights.length) {
      const hl = block("🌈 Những cảm xúc nổi bật");
      const ul = el("ul", "ai-ins-list");
      data.ai.highlights.forEach(h => ul.appendChild(el("li", "", h)));
      hl.appendChild(ul);
      wrap.appendChild(hl);
    }

    // 3. Nhận xét từ lapis AI
    if (data.ai.comment) {
      const c = block("💬 Nhận xét từ lapis AI", "comment");
      c.appendChild(el("p", "", data.ai.comment));
      wrap.appendChild(c);
    }

    // 4. Một lời hỏi thăm dành cho bạn
    if (data.ai.question) {
      const q = block("🌷 Một lời hỏi thăm dành cho bạn", "question");
      q.appendChild(el("p", "", data.ai.question));
      wrap.appendChild(q);
    }

    // 5. Gợi ý nhỏ dành cho bạn
    if (data.ai.suggestion) {
      const s = block("🍃 Gợi ý nhỏ dành cho bạn", "suggest");
      s.appendChild(el("p", "", data.ai.suggestion));
      wrap.appendChild(s);
    }

    wrap.appendChild(el("div", "ai-ins-foot",
      "Nhận xét do AI tạo ra từ ngày, cảm xúc và tiêu đề nhật ký của bạn, chỉ mang tính tham khảo " +
      "và không thay thế bác sĩ hay chuyên gia tâm lý. Kết quả không được lưu lại."));
    body.appendChild(wrap);
  }

  /* ---------- Gọi API ---------- */
  let running = false;

  async function analyze() {
    if (running) return;
    running = true;
    btn.disabled = true;
    showLoading();

    const r = currentRange();
    const payload = r.scope === "all"
      ? { scope: "all" }
      : { scope: "month", year: r.year, month: r.month };

    try {
      const res = await fetch("/api/insight", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + getToken(),
        },
        body: JSON.stringify(payload),
      });

      let data = {};
      try { data = await res.json(); } catch (e) { /* không có nội dung */ }

      if (res.status === 401) {
        clearToken();
        window.location.href = "index.html";
        return;
      }
      if (!res.ok) {
        showNote(data.message || "lapis AI đang gặp sự cố, bạn thử lại sau nhé.", "error");
        return;
      }
      if (data.notEnough) {
        showNote(data.message, "warn");
        return;
      }
      renderResult(data);
    } catch (e) {
      showNote("Không kết nối được tới máy chủ. Hãy kiểm tra server rồi thử lại.", "error");
    } finally {
      running = false;
      btn.disabled = false;
    }
  }

  btn.addEventListener("click", analyze);

  /* ---------- Khi đổi tháng / đổi phạm vi: cập nhật nhãn, bỏ kết quả cũ ---------- */
  ["prevMonth", "nextMonth", "scopeSwitch"].forEach(id => {
    const node = document.getElementById(id);
    if (node) node.addEventListener("click", () => setTimeout(() => { if (!running) showHint(); }, 0));
  });

  showHint();
  console.log("[Lapis AI] Đã nạp khu vực phân tích cảm xúc.");
})();