const { requireMethod, parseJson, sendJson, safeError } = require("../lib/http");
const { requireUser } = require("../lib/session");
const { query, withTransaction } = require("../lib/db");
const { getExamConfig, getAttemptQuestions } = require("../lib/exam");
const { checkRateLimit } = require("../lib/rate-limit");
const { getGuildMember } = require("../lib/discord");
const { notifyExamStarted } = require("../lib/discord-report");

function factionRoleId(slug) {
  try {
    const roles = JSON.parse(process.env.DISCORD_FACTION_ROLE_IDS || "{}");
    return roles[slug] || null;
  } catch {
    return null;
  }
}

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["POST"])) return;
  try {
    const user = await requireUser(req, res);
    if (!user) {
      sendJson(res, 401, { error: "Inicia sesión con Discord." });
      return;
    }
    if (!(await checkRateLimit(`exam-start:${user.id}`, 10))) {
      sendJson(res, 429, { error: "Demasiadas solicitudes. Intenta más tarde." });
      return;
    }
    const body = await parseJson(req);
    const modalitySlug = String(body.modality || "fundamentos");
    const config = await getExamConfig(modalitySlug);
    if (!config || !config.enabled) {
      sendJson(res, 400, { error: "Modalidad no disponible." });
      return;
    }
    if (config.examKind === "faction") {
      const whitelistRoleId = process.env.DISCORD_WHITELIST_ROLE_ID;
      if (!whitelistRoleId || !process.env.DISCORD_BOT_TOKEN || !process.env.DISCORD_GUILD_ID) {
        sendJson(res, 503, { error: "El acceso a exámenes de facción aún no está configurado." });
        return;
      }
      const member = await getGuildMember(user.discord_id);
      if (!member || !member.roles?.includes(whitelistRoleId)) {
        sendJson(res, 403, { error: "Necesitas el rol de whitelist en Discord para presentar este examen." });
        return;
      }
      if (!factionRoleId(config.slug)) {
        sendJson(res, 503, { error: "El rol de esta facción aún no está configurado." });
        return;
      }
    }

    const existing = await query(
      `SELECT * FROM attempts WHERE user_id=$1 AND modality_id=$2 AND status='EN_CURSO'
       ORDER BY started_at DESC LIMIT 1`,
      [user.id, config.modalityId]
    );
    if (existing.rows[0]) {
      const attempt = existing.rows[0];
      if (new Date(attempt.server_deadline).getTime() <= Date.now()) {
        await query(
          `UPDATE attempts SET status='ANULADO',invalidation_reason='Tiempo agotado',
           invalidated_at=NOW(),duration_seconds=EXTRACT(EPOCH FROM (NOW()-started_at))::INTEGER,
           updated_at=NOW() WHERE id=$1`,
          [attempt.id]
        );
      } else {
        const questions = await getAttemptQuestions(attempt.id);
        sendJson(res, 200, {
          attemptId: attempt.id,
          resumed: true,
          status: attempt.status,
          startedAt: attempt.started_at,
          serverDeadline: attempt.server_deadline,
          currentQuestionId: attempt.current_question_id,
          questions
        });
        return;
      }
    }

    const attempts = await query(
      `SELECT id,status,started_at FROM attempts
       WHERE user_id=$1 AND modality_id=$2 ORDER BY started_at DESC`,
      [user.id, config.modalityId]
    );
    if (attempts.rows.length >= config.attemptLimit) {
      sendJson(res, 403, { error: "Se alcanzó el límite de intentos." });
      return;
    }
    const last = attempts.rows[0];
    if (last) {
      const cooldownEnd =
        new Date(last.started_at).getTime() + config.cooldownSeconds * 1000;
      if (Date.now() < cooldownEnd) {
        sendJson(res, 429, {
          error: "Debes esperar antes de iniciar otro intento.",
          retryAfterSeconds: Math.ceil((cooldownEnd - Date.now()) / 1000)
        });
        return;
      }
    }

    const created = await withTransaction(async (client) => {
      const selected = await client.query(
        `WITH ranked AS (
           SELECT q.id,q.points,c.name AS section_name,
                  ROW_NUMBER() OVER (PARTITION BY q.category_id ORDER BY RANDOM()) AS section_position
           FROM questions q
           JOIN question_modalities qm ON qm.question_id=q.id
           LEFT JOIN categories c ON c.id=q.category_id
           WHERE q.active=true AND qm.modality_id=$1
         ), selected AS (
           SELECT id,points,section_name,section_position
           FROM ranked
           ORDER BY section_position,section_name NULLS FIRST
           LIMIT $2
         )
         SELECT id,points FROM selected
         ORDER BY section_name NULLS FIRST,section_position`,
        [config.modalityId, config.questionCount]
      );
      if (selected.rows.length < config.questionCount) {
        throw new Error("No hay suficientes preguntas activas.");
      }
      const attemptNumber = attempts.rows.length + 1;
      const attempt = await client.query(
        `INSERT INTO attempts
         (user_id,modality_id,status,attempt_number,time_limit_seconds,server_deadline)
         VALUES ($1,$2,'EN_CURSO',$3,$4,NOW()+($4::integer * INTERVAL '1 second'))
         RETURNING *`,
        [user.id, config.modalityId, attemptNumber, config.timeLimitSeconds]
      );
      const attemptRow = attempt.rows[0];
      for (let index = 0; index < selected.rows.length; index += 1) {
        await client.query(
          `INSERT INTO attempt_questions (attempt_id,question_id,position,points)
           VALUES ($1,$2,$3,$4)`,
          [attemptRow.id, selected.rows[index].id, index + 1, selected.rows[index].points]
        );
      }
      await client.query(
        "UPDATE attempts SET current_question_id=$1 WHERE id=$2",
        [selected.rows[0].id, attemptRow.id]
      );
      attemptRow.current_question_id = selected.rows[0].id;
      return attemptRow;
    });
    const questions = await getAttemptQuestions(created.id);
    try {
      await notifyExamStarted(created.id);
    } catch {
      // El registro en Discord no debe impedir que el examen comience.
    }
    sendJson(res, 201, {
      attemptId: created.id,
      resumed: false,
      status: created.status,
      startedAt: created.started_at,
      serverDeadline: created.server_deadline,
      currentQuestionId: created.current_question_id,
      questions
    });
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
