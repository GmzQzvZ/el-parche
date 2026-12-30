const { requireMethod, sendJson, safeError } = require("../lib/http");
const { query } = require("../lib/db");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["GET"])) return;
  try {
    const result = await query(
      `SELECT m.slug,m.name,m.description,m.question_count,m.time_limit_seconds,
              m.min_score,m.attempt_limit,m.cooldown_seconds,m.supervision_rules,m.exam_kind
       FROM modalities m WHERE m.enabled=true ORDER BY m.id`
    );
    sendJson(res, 200, {
      modalities: result.rows.map((row) => ({
        slug: row.slug,
        examKind: row.exam_kind || "general",
        name: row.name,
        description: row.description,
        questionCount: row.question_count,
        timeLimitSeconds: row.time_limit_seconds,
        minScore: Number(row.min_score),
        attemptLimit: row.attempt_limit,
        cooldownSeconds: row.cooldown_seconds,
        supervisionRules: row.supervision_rules
      }))
    });
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
