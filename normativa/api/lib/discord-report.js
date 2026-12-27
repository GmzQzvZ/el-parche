const { query } = require("./db");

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
    title: `Whitelist — ${type}`,
    color: type === "APROBADO" ? 0x4caf50 : type === "REPROBADO" ? 0xf44336 : 0xff9800,
    fields,
    timestamp: new Date().toISOString()
  };
}

async function sendWebhook(payload) {
  const webhook = process.env.DISCORD_WEBHOOK_URL;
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
  const webhook = process.env.DISCORD_WEBHOOK_URL;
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
    `SELECT a.*,u.discord_id,u.username,u.global_name
     FROM attempts a JOIN users u ON u.id=a.user_id WHERE a.id=$1`,
    [attemptId]
  );
  if (!data.rows[0]) return { skipped: true };
  const attempt = data.rows[0];
  const payload = { embeds: [buildEmbed(attempt, attempt, type)] };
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

module.exports = { notifyAttempt, buildEmbed };
