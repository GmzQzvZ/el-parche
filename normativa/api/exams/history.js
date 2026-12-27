const { requireMethod, sendJson, safeError } = require("../lib/http");
const { requireUser } = require("../lib/session");
const { query } = require("../lib/db");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["GET"])) return;
  try {
    const user = await requireUser(req, res);
    if (!user) {
      sendJson(res, 401, { error: "Inicia sesión con Discord." });
      return;
    }
    const result = await query(
      `SELECT a.id,a.status,a.score,a.correct_count,a.incorrect_count,a.open_count,
              a.started_at,a.submitted_at,a.duration_seconds,a.attempt_number,
              a.invalidation_reason,m.name AS modality
       FROM attempts a JOIN modalities m ON m.id=a.modality_id
       WHERE a.user_id=$1 ORDER BY a.started_at DESC`,
      [user.id]
    );
    sendJson(res, 200, { attempts: result.rows });
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
