const { requireMethod, sendJson, safeError } = require("../lib/http");
const { requireAdmin } = require("../lib/session");
const { query } = require("../lib/db");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["GET"])) return;
  try {
    const admin = await requireAdmin(req, res);
    if (!admin) {
      sendJson(res, 403, { error: "Permisos insuficientes." });
      return;
    }
    const attemptId = req.query.attemptId;
    if (!attemptId) {
      const result = await query(
        `SELECT a.*,u.discord_id,u.username,u.global_name,m.name AS modality
         FROM attempts a JOIN users u ON u.id=a.user_id
         JOIN modalities m ON m.id=a.modality_id
         ORDER BY a.started_at DESC`
      );
      sendJson(res, 200, { attempts: result.rows });
      return;
    }
    const attempt = await query(
      `SELECT a.*,u.discord_id,u.username,u.global_name,m.name AS modality,
              m.min_score
       FROM attempts a JOIN users u ON u.id=a.user_id
       JOIN modalities m ON m.id=a.modality_id WHERE a.id=$1`,
      [attemptId]
    );
    if (!attempt.rows[0]) {
      sendJson(res, 404, { error: "Intento no encontrado." });
      return;
    }
    const answers = await query(
      `SELECT aq.position,aq.points,q.id AS question_id,q.prompt,q.type,q.correct_options,a.selected_options,a.open_answer,
              a.is_correct,a.points_awarded
       FROM attempt_questions aq JOIN questions q ON q.id=aq.question_id
       LEFT JOIN answers a ON a.attempt_id=aq.attempt_id AND a.question_id=q.id
       WHERE aq.attempt_id=$1 ORDER BY aq.position`,
      [attemptId]
    );
    const infractions = await query(
      "SELECT reason,occurred_at,details FROM infractions WHERE attempt_id=$1 ORDER BY occurred_at",
      [attemptId]
    );
    sendJson(res, 200, {
      attempt: attempt.rows[0],
      answers: answers.rows,
      infractions: infractions.rows
    });
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
