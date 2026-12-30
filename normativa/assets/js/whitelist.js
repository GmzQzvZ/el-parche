const authStatus = document.getElementById("authStatus");
const authDot = document.getElementById("authDot");
const loginButton = document.getElementById("loginButton");
const logoutButton = document.getElementById("logoutButton");
const startButton = document.getElementById("startButton");
const modalitySelect = document.getElementById("modality");
const startMessage = document.getElementById("startMessage");
const history = document.getElementById("history");

async function api(url, options) {
    const response = await fetch(url, {
        credentials: "same-origin",
        headers: options?.body ? { "Content-Type": "application/json" } : undefined,
        ...options
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Solicitud no válida.");
    return data;
}

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

async function loadConfig() {
    const data = await api("/api/exams/config");
    modalitySelect.innerHTML = data.modalities
        .map((item) => `<option value="${escapeHtml(item.slug)}">${escapeHtml(item.name)} · ${escapeHtml(item.questionCount)} preguntas${item.examKind === "faction" ? " · requiere whitelist Discord" : ""}</option>`)
        .join("");
}

async function loadHistory() {
    try {
        const data = await api("/api/exams/history");
        if (!data.attempts.length) {
            history.textContent = "Todavía no tienes evaluaciones.";
            return;
        }
        history.innerHTML = `<table class="vp-table"><thead><tr><th>Modalidad</th><th>Estado</th><th>Puntuación</th><th>Intento</th><th>Fecha</th></tr></thead><tbody>${data.attempts.map((item) => `
            <tr><td>${escapeHtml(item.modality)}</td><td>${escapeHtml(item.status)}</td><td>${escapeHtml(item.score ?? "-")}</td><td>${escapeHtml(item.attempt_number)}</td><td>${escapeHtml(new Date(item.started_at).toLocaleString("es"))}</td></tr>`).join("")}</tbody></table>`;
    } catch {
        history.textContent = "No se pudo cargar el historial.";
    }
}

async function loadAuth() {
    try {
        const data = await api("/api/auth/me");
        authStatus.textContent = `Sesión: ${data.user.globalName || data.user.username}`;
        authDot.classList.add("ok");
        loginButton.classList.add("vp-hidden");
        logoutButton.classList.remove("vp-hidden");
        startButton.disabled = false;
        await loadHistory();
    } catch {
        authStatus.textContent = "Inicia sesión para presentar el examen.";
        authDot.classList.remove("ok");
        startButton.disabled = true;
    }
}

startButton.addEventListener("click", async () => {
    startMessage.textContent = "";
    startButton.disabled = true;
    try {
        const data = await api("/api/exams/start", {
            method: "POST",
            body: JSON.stringify({ modality: modalitySelect.value })
        });
        window.location.href = `exam.html?attempt=${encodeURIComponent(data.attemptId)}&modality=${encodeURIComponent(modalitySelect.value)}`;
    } catch (error) {
        startMessage.textContent = error.message;
        startButton.disabled = false;
    }
});

logoutButton.addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST" });
    window.location.reload();
});

loadConfig().then(loadAuth).catch(() => {
    startMessage.textContent = "No se pudo cargar la configuración.";
});
