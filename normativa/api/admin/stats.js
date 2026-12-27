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
      `SELECT
         (SELECT COUNT(*) FROM users) AS candidates,
         COUNT(*) FILTER (WHERE status='APROBADO') AS approved,
         COUNT(*) FILTER (WHERE status='REPROBADO') AS rejected,
         COUNT(*) FILTER (WHERE status='ANULADO') AS annulled,
         COUNT(*) FILTER (WHERE status='PENDIENTE_REVISION') AS pending,
         ROUND(COALESCE(AVG(score),0)) AS average_score,
         CASE WHEN COUNT(*)=0 THEN 0 ELSE
           ROUND(100.0 * COUNT(*) FILTER (WHERE status='APROBADO') / COUNT(*),2)
         END AS approval_rate
       FROM attempts`
    );
    sendJson(res, 200, result.rows[0]);
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
