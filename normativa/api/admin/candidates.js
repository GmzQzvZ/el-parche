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
    const result = await query(
      `SELECT u.id,u.discord_id,u.username,u.global_name,u.avatar,
              COUNT(a.id) AS attempt_count,
              MAX(a.started_at) AS last_attempt,
              MAX(a.status) FILTER (WHERE a.status IN ('APROBADO','REPROBADO','ANULADO','PENDIENTE_REVISION')) AS latest_status,
              ROUND(MAX(a.score)) AS best_score
       FROM users u LEFT JOIN attempts a ON a.user_id=u.id
       GROUP BY u.id ORDER BY u.created_at DESC`
    );
    sendJson(res, 200, { candidates: result.rows });
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
