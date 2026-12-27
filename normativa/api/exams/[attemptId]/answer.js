const { requireMethod, parseJson, sendJson, safeError } = require("../../lib/http");
const { requireUser } = require("../../lib/session");
const { query } = require("../../lib/db");
const { getAttempt, validateAnswer } = require("../../lib/exam");
const { checkRateLimit } = require("../../lib/rate-limit");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["POST"])) return;
  try {
    const user = await requireUser(req, res);
    if (!user) {
      sendJson(res, 401, { error: "Inicia sesión con Discord." });
      return;
    }
    if (!(await checkRateLimit(`exam-answer:${user.id}`, 60))) {
      sendJson(res, 429, { error: "Demasiadas solicitudes." });
      return;
    }
    const attemptId = req.query.attemptId;
    const attempt = await getAttempt(attemptId, user.id);
    if (!attempt || attempt.status !== "EN_CURSO") {
      sendJson(res, 409, { error: "El intento no está activo." });
      return;
    }
    if (new Date(attempt.server_deadline).getTime() <= Date.now()) {
      sendJson(res, 409, { error: "El tiempo del intento terminó." });
      return;
    }
    const body = await parseJson(req);
    const questionResult = await query(
      `SELECT q.* FROM attempt_questions aq
       JOIN questions q ON q.id=aq.question_id
       WHERE aq.attempt_id=$1 AND q.id=$2`,
      [attemptId, body.questionId]
    );
    if (!questionResult.rows[0]) {
      sendJson(res, 400, { error: "Pregunta no válida para este intento." });
      return;
    }
    const answer = validateAnswer(
      questionResult.rows[0],
      body.selectedOptions,
      body.openAnswer
    );
    await query(
      `INSERT INTO answers (attempt_id,question_id,selected_options,open_answer,answered_at)
       VALUES ($1,$2,$3,$4,NOW())
       ON CONFLICT (attempt_id,question_id) DO UPDATE SET
         selected_options=EXCLUDED.selected_options,
         open_answer=EXCLUDED.open_answer,
         answered_at=NOW()`,
      [attemptId, body.questionId, JSON.stringify(answer.selectedOptions), answer.openAnswer]
    );
    if (body.currentQuestionId) {
      const current = await query(
        "SELECT 1 FROM attempt_questions WHERE attempt_id=$1 AND question_id=$2",
        [attemptId, body.currentQuestionId]
      );
      if (current.rows[0]) {
        await query(
          "UPDATE attempts SET current_question_id=$1,updated_at=NOW() WHERE id=$2",
          [body.currentQuestionId, attemptId]
        );
      }
    }
    sendJson(res, 200, { ok: true });
  } catch (error) {
    sendJson(res, 400, safeError(error));
  }
};
