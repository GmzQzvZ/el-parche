const { query } = require("./db");

function safeQuestion(row) {
  return {
    id: row.id,
    prompt: row.prompt,
    type: row.type,
    options: row.options || [],
    points: Number(row.points),
    normativeReference: row.normative_reference,
    category: row.category
  };
}

async function getExamConfig(modalitySlug) {
  const modalityResult = await query(
    `SELECT m.*, s.value AS settings_value
     FROM modalities m
     LEFT JOIN settings s ON s.key='exam'
     WHERE m.slug=$1`,
    [modalitySlug]
  );
  if (!modalityResult.rows[0]) return null;
  const row = modalityResult.rows[0];
  const defaults = row.settings_value || {};
  return {
    modalityId: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    enabled: row.enabled,
    examKind: row.exam_kind || "general",
    questionCount: Number(row.question_count || defaults.questionCount || 15),
    timeLimitSeconds: Number(row.time_limit_seconds || defaults.timeLimitSeconds || 1200),
    minScore: Number(row.min_score || defaults.minScore || 80),
    attemptLimit: Number(row.attempt_limit || defaults.attemptLimit || 3),
    cooldownSeconds: Number(row.cooldown_seconds || defaults.cooldownSeconds || 3600),
    supervisionRules: row.supervision_rules || defaults.supervisionRules || {}
  };
}

async function getAttempt(attemptId, userId) {
  const result = await query(
    `SELECT * FROM attempts WHERE id=$1 AND user_id=$2`,
    [attemptId, userId]
  );
  return result.rows[0] || null;
}

async function getAttemptQuestions(attemptId) {
  const result = await query(
    `SELECT q.id,q.prompt,q.type,q.options,q.points,q.normative_reference,
            c.name AS category, aq.position
     FROM attempt_questions aq
     JOIN questions q ON q.id=aq.question_id
     LEFT JOIN categories c ON c.id=q.category_id
     WHERE aq.attempt_id=$1
     ORDER BY aq.position`,
    [attemptId]
  );
  return result.rows.map(safeQuestion);
}

function validateAnswer(question, selectedOptions, openAnswer) {
  if (question.type === "open") {
    const answer = String(openAnswer || "").trim();
    if (!answer || answer.length > 5000) {
      throw new Error("La respuesta abierta no es válida.");
    }
    return { selectedOptions: [], openAnswer: answer };
  }
  const options = Array.isArray(question.options) ? question.options : [];
  const validIds = new Set(options.map((option) => option.id));
  const selected = Array.isArray(selectedOptions)
    ? [...new Set(selectedOptions.map(String))]
    : [];
  if (selected.length === 0 || selected.some((id) => !validIds.has(id))) {
    throw new Error("La selección no es válida.");
  }
  if (question.type === "single" && selected.length !== 1) {
    throw new Error("Esta pregunta admite una sola respuesta.");
  }
  if (question.type === "multi" && selected.length < 2) {
    throw new Error("Esta pregunta admite varias respuestas.");
  }
  return { selectedOptions: selected, openAnswer: null };
}

async function gradeAttempt(attemptId, minScore) {
  const result = await query(
    `SELECT q.id,q.type,q.correct_options,aq.points,a.selected_options,a.open_answer
     FROM attempt_questions aq
     JOIN questions q ON q.id=aq.question_id
     LEFT JOIN answers a ON a.attempt_id=aq.attempt_id AND a.question_id=q.id
     WHERE aq.attempt_id=$1
     ORDER BY aq.position`,
    [attemptId]
  );
  let correctCount = 0;
  let incorrectCount = 0;
  let openCount = 0;
  let score = 0;

  for (const row of result.rows) {
    if (row.type === "open") {
      openCount += 1;
      continue;
    }
    if (!row.selected_options) {
      incorrectCount += 1;
      continue;
    }
    const selected = [...row.selected_options].sort();
    const correct = [...(row.correct_options || [])].sort();
    const isCorrect =
      selected.length === correct.length &&
      selected.every((value, index) => value === correct[index]);
    if (isCorrect) {
      correctCount += 1;
      score += Number(row.points);
    } else {
      incorrectCount += 1;
    }
  }

  const normalizedScore = Math.round(Math.min(100, score));
  const status = openCount > 0
    ? "PENDIENTE_REVISION"
    : normalizedScore >= Number(minScore)
      ? "APROBADO"
      : "REPROBADO";
  return {
    status,
    score: normalizedScore,
    correctCount,
    incorrectCount,
    openCount
  };
}

module.exports = {
  getExamConfig,
  getAttempt,
  getAttemptQuestions,
  validateAnswer,
  gradeAttempt
};
