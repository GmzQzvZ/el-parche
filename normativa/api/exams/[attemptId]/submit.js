const { requireMethod, sendJson, safeError } = require("../../lib/http");
const { requireUser } = require("../../lib/session");
const { query } = require("../../lib/db");
const { getAttempt, gradeAttempt, getExamConfig } = require("../../lib/exam");
const { notifyAttempt, assignApprovedRole } = require("../../lib/discord-report");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["POST"])) return;
  try {
    const user = await requireUser(req, res);
    if (!user) {
      sendJson(res, 401, { error: "Inicia sesión con Discord." });
      return;
    }
    const attemptId = req.query.attemptId;
    const attempt = await getAttempt(attemptId, user.id);
    if (!attempt || attempt.status !== "EN_CURSO") {
      sendJson(res, 409, { error: "El intento no está activo." });
      return;
    }
    const now = Date.now();
    if (new Date(attempt.server_deadline).getTime() <= now) {
      await query(
        `UPDATE attempts SET status='ANULADO',invalidation_reason='Tiempo agotado',
         invalidated_at=NOW(),duration_seconds=EXTRACT(EPOCH FROM (NOW()-started_at))::INTEGER
         WHERE id=$1`,
        [attemptId]
      );
      await notifyAttempt(attemptId, "ANULADO");
      sendJson(res, 409, { error: "El tiempo del intento terminó." });
      return;
    }
    const missing = await query(
      `SELECT COUNT(*) AS count FROM attempt_questions aq
       LEFT JOIN answers a ON a.attempt_id=aq.attempt_id AND a.question_id=aq.question_id
       WHERE aq.attempt_id=$1 AND a.question_id IS NULL`,
      [attemptId]
    );
    if (Number(missing.rows[0].count) > 0) {
      sendJson(res, 400, { error: "Debes responder todas las preguntas." });
      return;
    }
    const config = await getExamConfig(
      (await query("SELECT slug FROM modalities WHERE id=$1", [attempt.modality_id])).rows[0].slug
    );
    const grade = await gradeAttempt(attemptId, config.minScore);
    const duration = Math.floor((now - new Date(attempt.started_at).getTime()) / 1000);
    await query(
      `UPDATE attempts SET status=$1,score=$2,correct_count=$3,incorrect_count=$4,
       open_count=$5,submitted_at=NOW(),duration_seconds=$6,updated_at=NOW()
       WHERE id=$7`,
      [grade.status, grade.score, grade.correctCount, grade.incorrectCount, grade.openCount, duration, attemptId]
    );
    let roleAssignment = { skipped: true };
    if (grade.status === "APROBADO") {
      try {
        roleAssignment = await assignApprovedRole(attemptId);
      } catch (error) {
        roleAssignment = { assigned: false, error: error.message };
      }
    }
    if (grade.status !== "PENDIENTE_REVISION") {
      await notifyAttempt(attemptId, grade.status);
    }
    sendJson(res, 200, {
      status: grade.status,
      score: grade.score,
      correctCount: grade.correctCount,
      incorrectCount: grade.incorrectCount,
      openCount: grade.openCount,
      roleAssignment
    });
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
