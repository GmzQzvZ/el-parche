const { requireMethod, parseJson, sendJson, safeError } = require("../lib/http");
const { requireAdmin } = require("../lib/session");
const { query, withTransaction } = require("../lib/db");
const { notifyAttempt, assignApprovedRole } = require("../lib/discord-report");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["POST"])) return;
  try {
    const admin = await requireAdmin(req, res, ["admin", "reviewer"]);
    if (!admin) {
      sendJson(res, 403, { error: "Permisos insuficientes." });
      return;
    }
    const body = await parseJson(req);
    const attemptId = body.attemptId;
    const attempt = await query(
      "SELECT * FROM attempts WHERE id=$1 AND status='PENDIENTE_REVISION'",
      [attemptId]
    );
    if (!attempt.rows[0]) {
      sendJson(res, 409, { error: "El intento no está pendiente de revisión." });
      return;
    }
    const reviews = new Map(
      (body.openAnswers || []).map((item) => [item.questionId, item.correct === true])
    );
    const result = await withTransaction(async (client) => {
      const questions = await client.query(
        `SELECT aq.question_id,q.type,q.correct_options,q.points,a.selected_options,a.open_answer
         FROM attempt_questions aq JOIN questions q ON q.id=aq.question_id
         LEFT JOIN answers a ON a.attempt_id=aq.attempt_id AND a.question_id=q.id
         WHERE aq.attempt_id=$1`,
        [attemptId]
      );
      let score = 0;
      let correctCount = 0;
      let incorrectCount = 0;
      let openCount = 0;
      for (const row of questions.rows) {
        if (row.type === "open") {
          openCount += 1;
          if (!reviews.has(row.question_id)) {
            throw new Error("Falta calificar una respuesta abierta.");
          }
          const isCorrect = reviews.get(row.question_id);
          const points = isCorrect ? Number(row.points) : 0;
          await client.query(
            `UPDATE answers SET is_correct=$1,points_awarded=$2 WHERE attempt_id=$3 AND question_id=$4`,
            [isCorrect, points, attemptId, row.question_id]
          );
          if (isCorrect) {
            correctCount += 1;
            score += points;
          } else {
            incorrectCount += 1;
          }
          continue;
        }
        const selected = [...(row.selected_options || [])].sort();
        const correct = [...(row.correct_options || [])].sort();
        const isCorrect =
          selected.length === correct.length &&
          selected.every((value, index) => value === correct[index]);
        const points = isCorrect ? Number(row.points) : 0;
        await client.query(
          `UPDATE answers SET is_correct=$1,points_awarded=$2 WHERE attempt_id=$3 AND question_id=$4`,
          [isCorrect, points, attemptId, row.question_id]
        );
        if (isCorrect) {
          correctCount += 1;
          score += points;
        } else {
          incorrectCount += 1;
        }
      }
      const config = await client.query(
        "SELECT min_score FROM modalities WHERE id=$1",
        [attempt.rows[0].modality_id]
      );
      const normalizedScore = Math.round(Math.min(100, score));
      const status = normalizedScore >= Number(config.rows[0].min_score) ? "APROBADO" : "REPROBADO";
      await client.query(
        `UPDATE attempts SET status=$1,score=$2,correct_count=$3,incorrect_count=$4,
         open_count=$5,review_notes=$6,reviewed_by=$7,reviewed_at=NOW(),updated_at=NOW()
         WHERE id=$8`,
        [status, normalizedScore, correctCount, incorrectCount, openCount, body.notes || "", admin.id, attemptId]
      );
      return { status, score: normalizedScore, correctCount, incorrectCount, openCount };
    });
    let roleAssignment = { skipped: true };
    if (result.status === "APROBADO") {
      try {
        roleAssignment = await assignApprovedRole(attemptId);
      } catch (error) {
        roleAssignment = { assigned: false, error: error.message };
      }
    }
    await notifyAttempt(attemptId, result.status);
    sendJson(res, 200, { ...result, roleAssignment });
  } catch (error) {
    sendJson(res, 400, safeError(error));
  }
};
