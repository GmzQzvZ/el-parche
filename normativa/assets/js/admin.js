const adminMessage = document.getElementById("adminMessage");
const adminApp = document.getElementById("adminApp");

function escapeHtml(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function formatScore(value) {
    return value === null || value === undefined ? "-" : String(Math.round(Number(value)));
}

async function api(url, options = {}) {
    const response = await fetch(url, {
        credentials: "same-origin",
        headers: options.body ? { "Content-Type": "application/json" } : undefined,
        ...options
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Solicitud no válida.");
    return data;
}

function table(headers, rows) {
    return `<div class="vp-table-wrap"><table class="vp-table"><thead><tr>${headers.map((header) => `<th>${header}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}

async function loadStats() {
    const data = await api("/api/admin/stats");
    document.getElementById("dashboard").innerHTML = `
        <div class="vp-metrics">
            <div class="vp-metric"><strong>${data.candidates}</strong>Aspirantes</div>
            <div class="vp-metric"><strong>${data.approved}</strong>Aprobados</div>
            <div class="vp-metric"><strong>${data.rejected}</strong>Reprobados</div>
            <div class="vp-metric"><strong>${data.annulled}</strong>Anulados</div>
            <div class="vp-metric"><strong>${data.pending}</strong>En revisión</div>
            <div class="vp-metric"><strong>${Number(data.approval_rate).toFixed(1)}%</strong>Aprobación</div>
            <div class="vp-metric"><strong>${formatScore(data.average_score)}</strong>Promedio</div>
        </div>`;
}

async function loadCandidates() {
    const data = await api("/api/admin/candidates");
    document.getElementById("candidates").innerHTML = table(
        ["Usuario", "Discord ID", "Estado", "Mejor", "Intentos", "Última fecha"],
        data.candidates.map((item) => `<tr><td>${escapeHtml(item.global_name || item.username)}</td><td>${escapeHtml(item.discord_id)}</td><td>${escapeHtml(item.latest_status || "-")}</td><td>${escapeHtml(formatScore(item.best_score))}</td><td>${escapeHtml(item.attempt_count)}</td><td>${escapeHtml(item.last_attempt ? new Date(item.last_attempt).toLocaleString("es") : "-")}</td></tr>`)
    );
}

async function loadAttempts() {
    const data = await api("/api/admin/attempts");
    document.getElementById("attempts").innerHTML = table(
        ["Aspirante", "Modalidad", "Estado", "Puntuación", "Intento", "Fecha", "Detalle"],
        data.attempts.map((item) => `<tr><td>${escapeHtml(item.global_name || item.username)}</td><td>${escapeHtml(item.modality)}</td><td>${escapeHtml(item.status)}</td><td>${escapeHtml(formatScore(item.score))}</td><td>${escapeHtml(item.attempt_number)}</td><td>${escapeHtml(new Date(item.started_at).toLocaleString("es"))}</td><td><button class="vp-button secondary" data-attempt="${escapeHtml(item.id)}">Ver</button></td></tr>`)
    );
    document.querySelectorAll("[data-attempt]").forEach((button) => {
        button.addEventListener("click", () => showAttempt(button.dataset.attempt));
    });
}

async function showAttempt(id) {
    const data = await api(`/api/admin/attempts?attemptId=${encodeURIComponent(id)}`);
    const openAnswers = data.answers.filter((answer) => answer.type === "open");
    const reviewForm = openAnswers.length ? `
        <div class="vp-card"><h3>Revisión manual</h3>
        ${openAnswers.map((answer) => `<label>${escapeHtml(answer.prompt)}<textarea data-open="${escapeHtml(answer.question_id || "")}" rows="3">${escapeHtml(answer.open_answer || "")}</textarea><select data-correct="${escapeHtml(answer.question_id || "")}"><option value="false">Incorrecta</option><option value="true">Correcta</option></select></label>`).join("")}
        <button id="reviewButton" class="vp-button">Guardar revisión</button></div>` : "";
    document.getElementById("attempts").insertAdjacentHTML("beforeend", `
        <div class="vp-card"><h2>Detalle ${data.attempt.id}</h2>
        <p>Estado: ${escapeHtml(data.attempt.status)} · Puntuación: ${escapeHtml(formatScore(data.attempt.score))} · Motivo: ${escapeHtml(data.attempt.invalidation_reason || "-")}</p>
        ${table(["Pregunta", "Respuesta", "Correcta"], data.answers.map((answer) => `<tr><td>${escapeHtml(answer.prompt)}</td><td>${escapeHtml(answer.open_answer || (answer.selected_options || []).join(", "))}</td><td>${escapeHtml(answer.is_correct ?? "-")}</td></tr>`))}
        ${reviewForm}</div>`);
    const reviewButton = document.getElementById("reviewButton");
    if (reviewButton) {
        const preview = document.createElement("p");
        const reviewPanel = reviewButton.parentElement;
        preview.id = "reviewPreview";
        reviewPanel.insertBefore(preview, reviewButton);
        const updateReviewPreview = () => {
            let score = 0;
            for (const answer of data.answers) {
                const points = Number(answer.points || 0);
                if (answer.type === "open") {
                    const correct = document.querySelector(`[data-correct="${answer.question_id}"]`).value === "true";
                    if (correct) score += points;
                    continue;
                }
                const selected = [...(answer.selected_options || [])].sort();
                const correct = [...(answer.correct_options || [])].sort();
                if (selected.length === correct.length && selected.every((value, index) => value === correct[index])) {
                    score += points;
                }
            }
            const roundedScore = Math.round(Math.min(100, score));
            const approved = roundedScore >= Number(data.attempt.min_score);
            preview.textContent = `Puntaje estimado: ${roundedScore} · ${approved ? "Aprobar" : "Rechazar"} (mínimo: ${formatScore(data.attempt.min_score)})`;
            reviewButton.textContent = approved ? "Guardar y aprobar" : "Guardar y rechazar";
        };
        document.querySelectorAll("[data-correct]").forEach((select) => {
            select.addEventListener("change", updateReviewPreview);
        });
        updateReviewPreview();
        reviewButton.addEventListener("click", async () => {
            const openAnswersPayload = openAnswers.map((answer) => ({
                questionId: answer.question_id,
                correct: document.querySelector(`[data-correct="${answer.question_id}"]`).value === "true"
            }));
            await api("/api/admin/review", {
                method: "POST",
                body: JSON.stringify({ attemptId: id, openAnswers: openAnswersPayload })
            });
            window.location.reload();
        });
    }
}

async function loadQuestions() {
    const data = await api("/api/admin/questions");
    const categoryIds = [...new Set(data.questions.map((item) => item.category_id))];
    const categoryOptions = categoryIds.map((id) => `<option value="${id}">${id}</option>`).join("");
    document.getElementById("questions").innerHTML = `
        <div class="vp-card"><h2>Crear / editar pregunta</h2>
        <form id="questionForm" class="vp-form">
            <input name="id" type="hidden">
            <label>Enunciado<textarea name="prompt" required></textarea></label>
            <label>Categoría<select name="categoryId">${categoryOptions}</select></label>
            <label>Tipo<select name="type"><option value="single">Selección única</option><option value="multi">Selección múltiple</option><option value="open">Respuesta abierta</option></select></label>
            <label>Opciones JSON<textarea name="options" rows="4">[]</textarea></label>
            <label>Correctas JSON<textarea name="correctOptions" rows="2">[]</textarea></label>
            <label>Referencia normativa<input name="normativeReference" required></label>
            <label>Dificultad<select name="difficulty"><option>easy</option><option>medium</option><option>hard</option></select></label>
            <label>Puntos<input name="points" type="number" value="6.67" step=".01"></label>
            <label>Modalidades JSON<input name="modalityIds" value="[1,2,3,4]"></label>
            <label>Activa<select name="active"><option value="true">Sí</option><option value="false">No</option></select></label>
            <button class="vp-button" type="submit">Guardar</button>
        </form></div>
        ${table(["Pregunta", "Tipo", "Categoría", "Activa", "Acciones"], data.questions.map((item) => `<tr><td>${escapeHtml(item.prompt)}</td><td>${escapeHtml(item.type)}</td><td>${escapeHtml(item.category)}</td><td>${item.active ? "Sí" : "No"}</td><td><button class="vp-button secondary" data-edit="${escapeHtml(item.id)}">Editar</button><button class="vp-button secondary" data-delete="${escapeHtml(item.id)}">Eliminar</button></td></tr>`))}
    `;
    const form = document.getElementById("questionForm");
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form));
        const body = {
            id: values.id || undefined,
            categoryId: Number(values.categoryId),
            prompt: values.prompt,
            type: values.type,
            options: JSON.parse(values.options),
            correctOptions: JSON.parse(values.correctOptions),
            normativeReference: values.normativeReference,
            difficulty: values.difficulty,
            points: Number(values.points),
            modalityIds: JSON.parse(values.modalityIds),
            active: values.active === "true"
        };
        await api("/api/admin/questions", {
            method: body.id ? "PUT" : "POST",
            body: JSON.stringify(body)
        });
        await loadQuestions();
    });
    data.questions.forEach((item) => {
        document.querySelector(`[data-edit="${item.id}"]`).addEventListener("click", () => {
            form.elements.id.value = item.id;
            form.elements.prompt.value = item.prompt;
            form.elements.categoryId.value = item.category_id;
            form.elements.type.value = item.type;
            form.elements.options.value = JSON.stringify(item.options);
            form.elements.correctOptions.value = JSON.stringify(item.correct_options);
            form.elements.normativeReference.value = item.normative_reference;
            form.elements.difficulty.value = item.difficulty;
            form.elements.points.value = item.points;
            form.elements.modalityIds.value = JSON.stringify(item.modality_ids || []);
            form.elements.active.value = String(item.active);
        });
        document.querySelector(`[data-delete="${item.id}"]`).addEventListener("click", async () => {
            if (confirm("¿Eliminar esta pregunta?")) {
                await api("/api/admin/questions", {
                    method: "DELETE",
                    body: JSON.stringify({ id: item.id })
                });
                await loadQuestions();
            }
        });
    });
}

async function loadSettings() {
    const data = await api("/api/admin/settings");
    const first = data.modalities[0] || {};
    document.getElementById("settings").innerHTML = `
        <div class="vp-card"><h2>Configuración del examen</h2>
        <form id="settingsForm" class="vp-form">
            <label>Preguntas por intento<input name="questionCount" type="number" min="20" max="25" value="${first.question_count || 25}"></label>
            <label>Tiempo máximo (segundos)<input name="timeLimitSeconds" type="number" value="${first.time_limit_seconds || 1200}"></label>
            <label>Puntuación mínima<input name="minScore" type="number" value="${first.min_score || 80}"></label>
            <label>Límite de intentos<input name="attemptLimit" type="number" value="${first.attempt_limit || 3}"></label>
            <label>Espera entre intentos (segundos)<input name="cooldownSeconds" type="number" value="${first.cooldown_seconds || 3600}"></label>
            <label>Reglas de supervisión JSON<textarea name="supervisionRules" rows="4">${JSON.stringify(first.supervision_rules || {})}</textarea></label>
            <label>Exámenes habilitados (ID separados por coma)<input name="modalities" value="${data.modalities.filter((item) => item.enabled).map((item) => item.id).join(",")}"></label>
            <button class="vp-button" type="submit">Guardar configuración</button>
        </form></div>`;
    document.getElementById("settingsForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.target));
        await api("/api/admin/settings", {
            method: "PUT",
            body: JSON.stringify({
                questionCount: Number(values.questionCount),
                timeLimitSeconds: Number(values.timeLimitSeconds),
                minScore: Number(values.minScore),
                attemptLimit: Number(values.attemptLimit),
                cooldownSeconds: Number(values.cooldownSeconds),
                supervisionRules: JSON.parse(values.supervisionRules),
                modalities: values.modalities.split(",").filter(Boolean).map((id) => ({ id: Number(id), enabled: true }))
            })
        });
    });
}

async function loadRoles() {
    const data = await api("/api/admin/roles");
    document.getElementById("roles").innerHTML = `
        <div class="vp-card"><h2>Permisos administrativos</h2>
        <form id="roleForm" class="vp-form">
            <label>Discord ID<input name="discordId" required></label>
            <label>Rol<select name="role"><option value="admin">Admin</option><option value="reviewer">Revisor</option></select></label>
            <button class="vp-button" type="submit">Otorgar rol</button>
        </form>
        ${table(["Discord ID", "Rol", "Usuario", "Acción"], data.roles.map((item) => `<tr><td>${escapeHtml(item.discord_id)}</td><td>${escapeHtml(item.role)}</td><td>${escapeHtml(item.global_name || item.username || "-")}</td><td><button class="vp-button secondary" data-revoke="${escapeHtml(item.discord_id)}">Revocar</button></td></tr>`))}
    `;
    document.getElementById("roleForm").addEventListener("submit", async (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.target));
        await api("/api/admin/roles", {
            method: "POST",
            body: JSON.stringify(values)
        });
        await loadRoles();
    });
    document.querySelectorAll("[data-revoke]").forEach((button) => {
        button.addEventListener("click", async () => {
            await api("/api/admin/roles", {
                method: "DELETE",
                body: JSON.stringify({ discordId: button.dataset.revoke })
            });
            await loadRoles();
        });
    });
}

document.querySelectorAll(".vp-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
        document.querySelectorAll(".vp-tab").forEach((item) => item.classList.remove("active"));
        tab.classList.add("active");
        document.querySelectorAll(".vp-tab-panel").forEach((panel) => panel.classList.add("vp-hidden"));
        document.getElementById(tab.dataset.tab).classList.remove("vp-hidden");
    });
});

async function init() {
    try {
        await api("/api/admin/stats");
        adminMessage.classList.add("vp-hidden");
        adminApp.classList.remove("vp-hidden");
        await Promise.all([loadStats(), loadCandidates(), loadAttempts(), loadQuestions(), loadSettings(), loadRoles()]);
    } catch (error) {
        adminMessage.textContent = `${error.message} Inicia sesión con una cuenta autorizada.`;
        adminMessage.classList.add("vp-error");
    }
}

init();
