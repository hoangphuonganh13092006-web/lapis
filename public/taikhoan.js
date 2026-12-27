// =========================================
// 1. KIỂM TRA ĐĂNG NHẬP + GỌI API
// =========================================

if (!sessionStorage.getItem("baka_token")) {
    window.location.href = "index.html";
}

function clearSession() {
    sessionStorage.removeItem("baka_token");
    sessionStorage.removeItem("baka_user");
    window.location.href = "index.html";
}

async function api(url, method, body) {
    const res = await fetch(url, {
        method: method || "GET",
        headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + sessionStorage.getItem("baka_token")
        },
        body: body ? JSON.stringify(body) : undefined
    });

    let data = {};
    try { data = await res.json(); } catch (e) { /* không có nội dung */ }

    if (res.status === 401) {
        clearSession();
        throw new Error(data.message || "Hết phiên đăng nhập.");
    }
    if (!res.ok) {
        throw new Error(data.message || "Có lỗi xảy ra.");
    }
    return data;
}


// =========================================
// 2. THÔNG TIN NGƯỜI DÙNG
// =========================================

function getStoredUser() {
    try {
        return JSON.parse(sessionStorage.getItem("baka_user"));
    } catch (e) {
        return null;
    }
}

let currentUser = getStoredUser() || { id: null, email: "", displayName: "" };

function saveStoredUser() {
    sessionStorage.setItem("baka_user", JSON.stringify({
        id: currentUser.id,
        email: currentUser.email,
        displayName: currentUser.displayName
    }));
}

function shownName() {
    return currentUser.displayName
        || (currentUser.email ? currentUser.email.split("@")[0] : "")
        || "Người dùng lapis";
}


// =========================================
// 3. CÁC PHẦN TỬ
// =========================================

const settingsMenu = document.getElementById("settingsMenu");
const panels = document.querySelectorAll(".edit-panel");
const btnOpenSettings = document.getElementById("btnOpenSettings");
const btnCloseSettings = document.getElementById("btnCloseSettings");
const avatarInput = document.getElementById("avatar-input");


// =========================================
// 4. HIỂN THỊ THÔNG TIN
// =========================================

function loadUserData() {
    document.getElementById("display-name").textContent = shownName();
    document.getElementById("display-email").textContent =
        currentUser.email || "Chưa cập nhật email";
    document.getElementById("oldEmailDisplay").value = currentUser.email || "";
    renderAvatar(currentAvatar);
}


// =========================================
// 5. AVATAR
// Ảnh được lưu trong database (cột Users.Avatar), lấy về khi mở trang.
// =========================================

let currentAvatar = "";

function renderAvatar(src) {
    const img = document.getElementById("avatar-image");
    const icon = document.getElementById("avatar-icon");

    if (src) {
        img.src = src;
        img.style.display = "block";
        icon.style.display = "none";
    } else {
        img.style.display = "none";
        icon.style.display = "flex";
    }
}

// Thu nhỏ ảnh về 256x256 (cắt vuông giữa ảnh) cho nhẹ trước khi lưu
function shrinkImage(dataUrl, callback) {
    const image = new Image();
    image.onload = function () {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;

        const side = Math.min(image.width, image.height);
        const sx = (image.width - side) / 2;
        const sy = (image.height - side) / 2;

        canvas.getContext("2d").drawImage(image, sx, sy, side, side, 0, 0, size, size);
        callback(canvas.toDataURL("image/jpeg", 0.85));
    };
    image.onerror = function () { callback(null); };
    image.src = dataUrl;
}

document.getElementById("avatarWrapper")
    .addEventListener("click", function () {
        avatarInput.click();
    });

avatarInput.addEventListener("change", function (event) {
    const file = event.target.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
        showToast("File bạn chọn không phải ảnh!", "error");
        return;
    }

    if (file.size > 2 * 1024 * 1024) {
        showToast("Ảnh phải nhỏ hơn 2MB!", "error");
        return;
    }

    const reader = new FileReader();

    reader.onload = function (e) {
        shrinkImage(e.target.result, function (small) {
            if (!small) {
                showToast("Không đọc được ảnh này!", "error");
                return;
            }
            api("/api/account/avatar", "PUT", { avatar: small })
                .then(function (data) {
                    currentAvatar = small;
                    renderAvatar(small);
                    showToast(data.message, "success");
                })
                .catch(function (err) {
                    showToast(err.message, "error");
                });
        });
    };

    reader.readAsDataURL(file);
    avatarInput.value = "";
});


// =========================================
// 6. MỞ / ĐÓNG MENU CÀI ĐẶT
// =========================================

function closeAllPanels() {
    panels.forEach(function (panel) {
        panel.hidden = true;
    });
}

btnOpenSettings.addEventListener("click", function () {
    settingsMenu.hidden = false;
    btnOpenSettings.hidden = true;
    closeAllPanels();
    settingsMenu.scrollIntoView({ behavior: "smooth", block: "center" });
});

btnCloseSettings.addEventListener("click", function () {
    settingsMenu.hidden = true;
    btnOpenSettings.hidden = false;
    closeAllPanels();
});


// =========================================
// 7. MỞ FORM ĐƯỢC CHỌN
// =========================================

document.querySelectorAll(".setting-item").forEach(function (button) {
    button.addEventListener("click", function () {
        const panelId = button.dataset.panel;

        settingsMenu.hidden = true;
        closeAllPanels();
        document.getElementById(panelId).hidden = false;

        // Tự điền dữ liệu hiện tại
        if (panelId === "namePanel") {
            document.getElementById("newName").value = currentUser.displayName || "";
        }
        if (panelId === "emailPanel") {
            document.getElementById("oldEmailDisplay").value = currentUser.email || "";
        }

        document.getElementById(panelId).scrollIntoView({
            behavior: "smooth",
            block: "center"
        });
    });
});


// =========================================
// 8. QUAY LẠI MENU
// =========================================

document.querySelectorAll("[data-back]").forEach(function (button) {
    button.addEventListener("click", function () {
        closeAllPanels();
        settingsMenu.hidden = false;
        settingsMenu.scrollIntoView({ behavior: "smooth", block: "center" });
    });
});


// =========================================
// 9. GỬI FORM (dùng chung cho tên / email / mật khẩu)
// =========================================

async function submitForm(form, request, onSuccess) {
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;

    try {
        const data = await request();
        onSuccess(data);
        closeAllPanels();
        settingsMenu.hidden = false;
        showToast(data.message, "success");
    } catch (err) {
        showToast(err.message, "error");
    } finally {
        btn.disabled = false;
    }
}

// ĐỔI TÊN
document.getElementById("nameForm").addEventListener("submit", function (event) {
    event.preventDefault();

    const newName = document.getElementById("newName").value.trim();
    if (newName.length < 2) {
        showToast("Tên phải có ít nhất 2 ký tự!", "error");
        return;
    }

    submitForm(
        event.target,
        function () { return api("/api/account/name", "PUT", { displayName: newName }); },
        function (data) {
            currentUser.displayName = data.user.displayName;
            saveStoredUser();
            document.getElementById("display-name").textContent = shownName();
        }
    );
});

// ĐỔI EMAIL
document.getElementById("emailForm").addEventListener("submit", function (event) {
    event.preventDefault();

    const newEmail = document.getElementById("newEmail").value.trim();
    const password = document.getElementById("emailPassword").value;

    if (newEmail.toLowerCase() === (currentUser.email || "").toLowerCase()) {
        showToast("Email mới phải khác email hiện tại!", "error");
        return;
    }

    const form = event.target;
    submitForm(
        form,
        function () { return api("/api/account/email", "PUT", { newEmail: newEmail, password: password }); },
        function (data) {
            currentUser.email = data.user.email;
            saveStoredUser();
            document.getElementById("display-email").textContent = currentUser.email;
            document.getElementById("oldEmailDisplay").value = currentUser.email;
            form.reset();
            // Tên hiển thị trống thì đang lấy từ email nên cập nhật lại
            document.getElementById("display-name").textContent = shownName();
        }
    );
});

// ĐỔI MẬT KHẨU
document.getElementById("passwordForm").addEventListener("submit", function (event) {
    event.preventDefault();

    const oldPassword = document.getElementById("oldPassword").value;
    const newPassword = document.getElementById("newPassword").value;
    const confirmPassword = document.getElementById("confirmPassword").value;

    if (newPassword.length < 6) {
        showToast("Mật khẩu mới phải từ 6 ký tự!", "error");
        return;
    }
    if (newPassword === oldPassword) {
        showToast("Mật khẩu mới phải khác mật khẩu cũ!", "error");
        return;
    }
    if (newPassword !== confirmPassword) {
        showToast("Mật khẩu xác nhận không khớp!", "error");
        return;
    }

    const form = event.target;
    submitForm(
        form,
        function () {
            return api("/api/account/password", "PUT", {
                oldPassword: oldPassword,
                newPassword: newPassword
            });
        },
        function () { form.reset(); }
    );
});


// =========================================
// 10. THÔNG BÁO
// =========================================

let toastTimer;

function showToast(message, type) {
    const toast = document.getElementById("toast");

    toast.textContent = message;
    toast.className = "toast " + type + " show";

    clearTimeout(toastTimer);
    // Thông báo lỗi hiện lâu hơn để kịp đọc
    toastTimer = setTimeout(function () {
        toast.classList.remove("show");
    }, type === "error" ? 8000 : 3000);
}


// =========================================
// 11. ĐĂNG XUẤT
// =========================================

document.getElementById("btnLogout").addEventListener("click", function () {
    if (confirm("Bạn có muốn đăng xuất không?")) {
        clearSession();
    }
});


// =========================================
// 12. CHẠY: hiện dữ liệu đang có, rồi lấy bản mới nhất từ server
// =========================================

loadUserData();

api("/api/account")
    .then(function (data) {
        currentUser = data.user;
        currentAvatar = data.avatar || "";
        saveStoredUser();
        loadUserData();
    })
    .catch(function (err) {
        showToast("Không tải được thông tin từ máy chủ: " + err.message, "error");
    });