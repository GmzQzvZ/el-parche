const params = new URLSearchParams(window.location.search);
const modality = params.get("modality") || "fundamentos";
const questionCard = document.getElementById("questionCard");
const examMessage = document.getElementById("examMessage");
const questionPrompt = document.getElementById("questionPrompt");
const questionCounter = document.getElementById("questionCounter");
const options = document.getElementById("options");
const previousButton = document.getElementById("previousButton");
const nextButton = document.getElementById("nextButton");
const submitButton = document.getElementById("submitButton");
const timer = document.getElementById("timer");
const preExamModal = document.getElementById("preExamModal");
const preExamError = document.getElementById("preExamError");
const beginExamButton = document.getElementById("beginExamButton");
const cancelExamButton = document.getElementById("cancelExamButton");

let attempt = null;
let questions = [];
let index = 0;
let invalidated = false;
let fullscreenRequested = false;
let timerHandle = null;
let resizeHandle = null;

async function api(url, optionsArg = {}) {
    const response = await fetch(url, {
        credentials: "same-origin",
        headers: optionsArg.body ? { "Content-Type": "application/json" } : undefined,
        ...optionsArg
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Solicitud no válida.");
    return data;
}

function showMessage(message, isError = false) {
    examMessage.textContent = message;
    examMessage.className = `vp-card ${isError ? "vp-error" : "vp-success"}`;
    questionCard.classList.add("vp-hidden");
}

async function invalidate(reason, details = {}) {
    if (invalidated || !attempt) return;
    invalidated = true;
    clearInterval(timerHandle);
    const payload = JSON.stringify({ reason, details });
    const url = `/api/exams/${encodeURIComponent(attempt.attemptId)}/invalidate`;
    try {
        await fetch(url, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: payload
        });
    } catch {
        navigator.sendBeacon(url, new Blob([payload], { type: "application/json" }));
    }
    showMessage("Intento anulado por supervisión. No puedes continuar este intento.", true);
}

function isMobile() {
    return window.matchMedia("(pointer: coarse)").matches ||
        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

function shuffle(items) {
    const shuffled = [...items];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
        const randomIndex = Math.floor(Math.random() * (index + 1));
        [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
    }
    return shuffled;
}

function setupAntiCheat() {
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) invalidate("CAMBIO_PESTANA", { visibility: "hidden" });
    });
    window.addEventListener("blur", () => invalidate("CAMBIO_VENTANA", { focus: "lost" }));
    window.addEventListener("beforeunload", () => {
        if (!invalidated && attempt) {
            const payload = JSON.stringify({ reason: "ABANDONO", details: { event: "beforeunload" } });
            navigator.sendBeacon(
                `/api/exams/${encodeURIComponent(attempt.attemptId)}/invalidate`,
                new Blob([payload], { type: "application/json" })
            );
        }
    });
    document.addEventListener("fullscreenchange", () => {
        if (fullscreenRequested && !document.fullscreenElement) {
            invalidate("PANTALLA_COMPLETA", { fullscreen: "exit" });
        }
    });
    let initialWidth = window.innerWidth;
    let initialHeight = window.innerHeight;
    window.addEventListener("resize", () => {
        if (isMobile()) return;
        clearTimeout(resizeHandle);
        resizeHandle = setTimeout(() => {
            const widthDelta = Math.abs(window.innerWidth - initialWidth);
            const heightDelta = Math.abs(window.innerHeight - initialHeight);
            if (widthDelta > 20 || heightDelta > 20) {
                invalidate("REDIMENSIONAMIENTO", {
                    widthDelta,
                    heightDelta,
                    width: window.innerWidth,
                    height: window.innerHeight
                });
            }
            initialWidth = window.innerWidth;
            initialHeight = window.innerHeight;
        }, 700);
    });
}

function renderQuestion() {
    const question = questions[index];
    questionPrompt.textContent = question.prompt;
    const section = question.category || "General";
    const sectionPosition = questions.slice(0, index + 1).filter((item) => (item.category || "General") === section).length;
    const sectionTotal = questions.filter((item) => (item.category || "General") === section).length;
    questionCounter.textContent = `${section} · Pregunta ${sectionPosition} de ${sectionTotal} · Sección ${section} (${index + 1} de ${questions.length})`;
    options.innerHTML = "";
    if (question.type === "open") {
        const textarea = document.createElement("textarea");
        textarea.id = "openAnswer";
        textarea.rows = 6;
        textarea.maxLength = 5000;
        textarea.placeholder = "Escribe tu respuesta...";
        options.appendChild(textarea);
    } else {
        shuffle(question.options).forEach((option) => {
            const label = document.createElement("label");
            label.className = "vp-option";
            const input = document.createElement("input");
            input.type = question.type === "multi" ? "checkbox" : "radio";
            input.name = "answer";
            input.value = option.id;
            label.append(input, document.createTextNode(option.text));
            options.appendChild(label);
        });
    }
    previousButton.disabled = index === 0;
    nextButton.textContent = index === questions.length - 1 ? "Guardar última respuesta" : "Guardar y continuar";
    questionCard.classList.remove("vp-hidden");
    examMessage.classList.add("vp-hidden");
}

async function saveAnswer() {
    const question = questions[index];
    let selectedOptions = [];
    let openAnswer = "";
    if (question.type === "open") {
        openAnswer = document.getElementById("openAnswer").value.trim();
        if (!openAnswer) throw new Error("Escribe una respuesta.");
    } else {
        selectedOptions = [...options.querySelectorAll("input:checked")].map((input) => input.value);
        if (!selectedOptions.length) throw new Error("Selecciona una respuesta.");
    }
    await api(`/api/exams/${encodeURIComponent(attempt.attemptId)}/answer`, {
        method: "POST",
        body: JSON.stringify({
            questionId: question.id,
            selectedOptions,
            openAnswer,
            currentQuestionId: question.id
        })
    });
}

function startTimer() {
    clearInterval(timerHandle);
    const update = () => {
        const remaining = Math.max(0, Math.floor((new Date(attempt.serverDeadline).getTime() - Date.now()) / 1000));
        const minutes = Math.floor(remaining / 60);
        const seconds = remaining % 60;
        timer.textContent = `${minutes}:${String(seconds).padStart(2, "0")}`;
        if (remaining === 0) {
            clearInterval(timerHandle);
            invalidate("ABANDONO", { reason: "Tiempo agotado" });
        }
    };
    update();
    timerHandle = setInterval(update, 1000);
}

nextButton.addEventListener("click", async () => {
    try {
        await saveAnswer();
        if (index < questions.length - 1) {
            index += 1;
            renderQuestion();
        } else {
            submitButton.classList.remove("vp-hidden");
            showMessage("Todas las respuestas están registradas. Envía el examen para calificar.");
        }
    } catch (error) {
        showMessage(error.message, true);
    }
});

previousButton.addEventListener("click", () => {
    if (index > 0) {
        index -= 1;
        renderQuestion();
    }
});

submitButton.addEventListener("click", async () => {
    submitButton.disabled = true;
    try {
        const result = await api(`/api/exams/${encodeURIComponent(attempt.attemptId)}/submit`, {
            method: "POST"
        });
        clearInterval(timerHandle);
        showMessage(`Resultado: ${result.status}. Puntuación: ${result.score ?? "-"}.`);
    } catch (error) {
        showMessage(error.message, true);
        submitButton.disabled = false;
    }
});

async function init() {
    preExamModal.classList.remove("vp-hidden");
    cancelExamButton.focus();
}

cancelExamButton.addEventListener("click", () => {
    window.location.href = "/whitelist.html";
});

beginExamButton.addEventListener("click", async () => {
    preExamError.textContent = "";
    beginExamButton.disabled = true;
    cancelExamButton.disabled = true;
    try {
        fullscreenRequested = true;
        try {
            await document.documentElement.requestFullscreen();
        } catch {
            fullscreenRequested = false;
        }
        setupAntiCheat();
        attempt = await api("/api/exams/start", {
            method: "POST",
            body: JSON.stringify({ modality })
        });
        questions = attempt.questions;
        const current = questions.findIndex((question) => question.id === attempt.currentQuestionId);
        index = current >= 0 ? current : 0;
        startTimer();
        renderQuestion();
        preExamModal.classList.add("vp-hidden");
    } catch (error) {
        if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
        fullscreenRequested = false;
        preExamError.textContent = error.message;
        beginExamButton.disabled = false;
        cancelExamButton.disabled = false;
    }
});

init();
