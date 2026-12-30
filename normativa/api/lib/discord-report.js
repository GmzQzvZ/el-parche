const { query } = require("./db");
const { setGuildRole } = require("./discord");

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function buildEmbed(attempt, user, type) {
  const fields = [
    { name: "Aspirante", value: `${user.global_name || user.username} (${user.discord_id})`, inline: false },
    { name: "Puntuación", value: `${Number(attempt.score || 0).toFixed(2)} / 100`, inline: true },
    { name: "Intento", value: String(attempt.attempt_number), inline: true },
    { name: "Fecha", value: new Date(attempt.submitted_at || attempt.invalidated_at || Date.now()).toISOString(), inline: false }
  ];
  if (type === "APROBADO") {
    fields.push({ name: "Correctas", value: String(attempt.correct_count), inline: true });
    fields.push({ name: "Tiempo", value: `${attempt.duration_seconds || 0}s`, inline: true });
  } else if (type === "REPROBADO") {
    fields.push({ name: "Correctas", value: String(attempt.correct_count), inline: true });
    fields.push({ name: "Incorrectas", value: String(attempt.incorrect_count), inline: true });
    fields.push({ name: "Tiempo", value: `${attempt.duration_seconds || 0}s`, inline: true });
  } else {
    fields.push({ name: "Motivo", value: attempt.invalidation_reason || "No especificado", inline: false });
    fields.push({ name: "Pregunta en curso", value: attempt.current_question_id || "No registrada", inline: false });
    fields.push({ name: "Tiempo", value: `${attempt.duration_seconds || 0}s`, inline: true });
  }
  return {
    title: `${attempt.modality_name || "Examen"} — ${type}`,
    color: type === "APROBADO" ? 0x4caf50 : type === "REPROBADO" ? 0xf44336 : 0xff9800,
    fields,
    timestamp: new Date().toISOString()
  };
}

async function sendWebhook(payload, webhook = process.env.DISCORD_EXAM_RESULTS_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL) {
  if (!webhook) return { skipped: true };
  const response = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(`Discord respondió ${response.status}.`);
  }
  return { skipped: false };
}

async function notifyAttempt(attemptId, type) {
  const webhook = process.env.DISCORD_EXAM_RESULTS_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL;
  if (!webhook) return { skipped: true };
  await query(
    `INSERT INTO notifications (attempt_id,notification_type,status,attempts)
     VALUES ($1,$2,'pending',0)
     ON CONFLICT (attempt_id,notification_type) DO NOTHING`,
    [attemptId, type]
  );
  const claim = await query(
    `UPDATE notifications SET status='sending'
     WHERE attempt_id=$1 AND notification_type=$2
       AND status IN ('pending','failed')
     RETURNING status`,
    [attemptId, type]
  );
  if (!claim.rows[0]) {
    const existing = await query(
      "SELECT status FROM notifications WHERE attempt_id=$1 AND notification_type=$2",
      [attemptId, type]
    );
    return existing.rows[0]?.status === "sent"
      ? { duplicate: true }
      : { inProgress: true };
  }
  const data = await query(
    `SELECT a.*,u.discord_id,u.username,u.global_name,m.name AS modality_name,m.slug AS modality_slug
     FROM attempts a JOIN users u ON u.id=a.user_id JOIN modalities m ON m.id=a.modality_id WHERE a.id=$1`,
    [attemptId]
  );
  if (!data.rows[0]) return { skipped: true };
  const attempt = data.rows[0];
  const payload = {
    content: `<@${attempt.discord_id}> — ${attempt.modality_name}: **${type}**`,
    allowed_mentions: { users: [attempt.discord_id] },
    embeds: [buildEmbed(attempt, attempt, type)]
  };
  let lastError = null;
  for (let attemptNumber = 1; attemptNumber <= 3; attemptNumber += 1) {
    try {
      await sendWebhook(payload);
      await query(
        `UPDATE notifications SET status='sent',attempts=$1,sent_at=NOW(),last_error=NULL
         WHERE attempt_id=$2 AND notification_type=$3`,
        [attemptNumber, attemptId, type]
      );
      return { sent: true };
    } catch (error) {
      lastError = error.message;
      await query(
        `UPDATE notifications SET status='failed',attempts=$1,last_error=$2
         WHERE attempt_id=$3 AND notification_type=$4`,
        [attemptNumber, lastError, attemptId, type]
      );
      await sleep(attemptNumber * 250);
    }
  }
  return { sent: false, error: lastError };
}

async function notifyExamStarted(attemptId) {
  const webhook = process.env.DISCORD_EXAM_REGISTRATION_WEBHOOK_URL;
  if (!webhook) return { skipped: true };
  await query(
    `INSERT INTO notifications (attempt_id,notification_type,status,attempts)
     VALUES ($1,'INICIADO','pending',0)
     ON CONFLICT (attempt_id,notification_type) DO NOTHING`,
    [attemptId]
  );
  const claim = await query(
    `UPDATE notifications SET status='sending'
     WHERE attempt_id=$1 AND notification_type='INICIADO' AND status IN ('pending','failed')
     RETURNING status`,
    [attemptId]
  );
  if (!claim.rows[0]) return { duplicate: true };
  const data = await query(
    `SELECT a.attempt_number,a.started_at,m.name AS modality_name,u.discord_id,u.username,u.global_name
     FROM attempts a JOIN modalities m ON m.id=a.modality_id JOIN users u ON u.id=a.user_id
     WHERE a.id=$1`,
    [attemptId]
  );
  const attempt = data.rows[0];
  if (!attempt) return { skipped: true };
  try {
    await sendWebhook({
      content: `<@${attempt.discord_id}> inició **${attempt.modality_name}**`,
      allowed_mentions: { users: [attempt.discord_id] },
      embeds: [{
        title: "Examen iniciado",
        color: 0x3498db,
        fields: [
          { name: "Aspirante", value: `${attempt.global_name || attempt.username} (${attempt.discord_id})` },
          { name: "Examen", value: attempt.modality_name, inline: true },
          { name: "Intento", value: String(attempt.attempt_number), inline: true }
        ],
        timestamp: new Date(attempt.started_at).toISOString()
      }]
    }, webhook);
    await query(
      `UPDATE notifications SET status='sent',attempts=1,sent_at=NOW(),last_error=NULL
       WHERE attempt_id=$1 AND notification_type='INICIADO'`,
      [attemptId]
    );
    return { sent: true };
  } catch (error) {
    await query(
      `UPDATE notifications SET status='failed',attempts=1,last_error=$2
       WHERE attempt_id=$1 AND notification_type='INICIADO'`,
      [attemptId, error.message]
    );
    return { sent: false, error: error.message };
  }
}

async function assignApprovedRole(attemptId) {
  const result = await query(
    `SELECT u.discord_id,m.slug,m.exam_kind FROM attempts a
     JOIN users u ON u.id=a.user_id JOIN modalities m ON m.id=a.modality_id
     WHERE a.id=$1 AND a.status='APROBADO'`,
    [attemptId]
  );
  const attempt = result.rows[0];
  if (!attempt) return { skipped: true };
  let roleId = null;
  if (attempt.slug === "fundamentos") roleId = process.env.DISCORD_WHITELIST_ROLE_ID;
  if (attempt.exam_kind === "faction") {
    try { roleId = JSON.parse(process.env.DISCORD_FACTION_ROLE_IDS || "{}")[attempt.slug]; }
    catch { roleId = null; }
  }
  if (!roleId) return { skipped: true, missingConfiguration: true };
  await setGuildRole(attempt.discord_id, roleId, true);
  return { assigned: true };
}

module.exports = { notifyAttempt, notifyExamStarted, buildEmbed, assignApprovedRole };
