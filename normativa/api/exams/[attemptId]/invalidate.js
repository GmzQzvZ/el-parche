const { requireMethod, parseJson, sendJson, safeError } = require("../../lib/http");
const { requireUser } = require("../../lib/session");
const { query, withTransaction } = require("../../lib/db");
const { getAttempt } = require("../../lib/exam");
const { notifyAttempt } = require("../../lib/discord-report");
const { checkRateLimit } = require("../../lib/rate-limit");

const reasons = new Set([
  "CAMBIO_PESTANA",
  "CAMBIO_VENTANA",
  "MINIMIZACION",
  "PANTALLA_COMPLETA",
  "REDIMENSIONAMIENTO",
  "ABANDONO"
]);

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["POST"])) return;
  try {
    const user = await requireUser(req, res);
    if (!user) {
      sendJson(res, 401, { error: "Inicia sesión con Discord." });
      return;
    }
    if (!(await checkRateLimit(`exam-invalidate:${user.id}`, 10))) {
      sendJson(res, 429, { error: "Demasiadas solicitudes." });
      return;
    }
    const attemptId = req.query.attemptId;
    const attempt = await getAttempt(attemptId, user.id);
    if (!attempt) {
      sendJson(res, 404, { error: "Intento no encontrado." });
      return;
    }
    if (attempt.status !== "EN_CURSO") {
      sendJson(res, 200, { ok: true, alreadyFinalized: true });
      return;
    }
    const body = await parseJson(req);
    const reason = reasons.has(body.reason) ? body.reason : "ABANDONO";
    const duration = Math.floor((Date.now() - new Date(attempt.started_at).getTime()) / 1000);
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE attempts SET status='ANULADO',invalidation_reason=$1,
         invalidated_at=NOW(),duration_seconds=$2,updated_at=NOW()
         WHERE id=$3 AND status='EN_CURSO'`,
        [reason, duration, attemptId]
      );
      await client.query(
        `INSERT INTO infractions (attempt_id,reason,question_id,occurred_at,details)
         VALUES ($1,$2,$3,NOW(),$4)`,
        [
          attemptId,
          reason,
          attempt.current_question_id,
          JSON.stringify({
            source: "browser",
            currentQuestionId: attempt.current_question_id,
            details: body.details || {}
          })
        ]
      );
    });
    await notifyAttempt(attemptId, "ANULADO");
    sendJson(res, 200, { ok: true, status: "ANULADO" });
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
