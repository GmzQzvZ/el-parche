const { requireMethod, parseJson, sendJson, safeError } = require("../lib/http");
const { requireAdmin } = require("../lib/session");
const { query, withTransaction } = require("../lib/db");

module.exports = async function handler(req, res) {
  if (!["GET", "PUT"].includes(req.method)) {
    return requireMethod(req, res, ["GET", "PUT"]);
  }
  try {
    const admin = await requireAdmin(req, res, ["admin"]);
    if (!admin) {
      sendJson(res, 403, { error: "Permisos insuficientes." });
      return;
    }
    if (req.method === "GET") {
      const result = await query(
        `SELECT m.*,s.value AS global_settings FROM modalities m
         LEFT JOIN settings s ON s.key='exam' ORDER BY m.id`
      );
      sendJson(res, 200, { modalities: result.rows });
      return;
    }
    const body = await parseJson(req);
    const count = Number(body.questionCount);
    const time = Number(body.timeLimitSeconds);
    const minScore = Number(body.minScore);
    const attemptLimit = Number(body.attemptLimit);
    const cooldown = Number(body.cooldownSeconds);
    if (
      count < 20 || count > 25 ||
      time < 60 || time > 7200 ||
      minScore < 1 || minScore > 100 ||
      attemptLimit < 1 || attemptLimit > 20 ||
      cooldown < 0 || cooldown > 604800
    ) {
      sendJson(res, 400, { error: "Configuración fuera de rango." });
      return;
    }
    await withTransaction(async (client) => {
      await client.query(
        `INSERT INTO settings (key,value,updated_at)
         VALUES ('exam',$1,NOW())
         ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`,
        [JSON.stringify({
          questionCount: count,
          timeLimitSeconds: time,
          minScore,
          attemptLimit,
          cooldownSeconds: cooldown,
          supervisionRules: body.supervisionRules || {}
        })]
      );
      const enabledIds = (body.modalities || []).filter((modality) => modality.enabled !== false).map((modality) => modality.id);
      await client.query(
        "UPDATE modalities SET enabled=(id=ANY($1::INTEGER[])),updated_at=NOW()",
        [enabledIds]
      );
      for (const modality of body.modalities || []) {
        await client.query(
          `UPDATE modalities SET enabled=$1,question_count=$2,time_limit_seconds=$3,
           min_score=$4,attempt_limit=$5,cooldown_seconds=$6,supervision_rules=$7,
           updated_at=NOW() WHERE id=$8`,
          [
            modality.enabled !== false,
            count,
            time,
            minScore,
            attemptLimit,
            cooldown,
            JSON.stringify(body.supervisionRules || {}),
            modality.id
          ]
        );
      }
    });
    sendJson(res, 200, { ok: true });
  } catch (error) {
    sendJson(res, 400, safeError(error));
  }
};
