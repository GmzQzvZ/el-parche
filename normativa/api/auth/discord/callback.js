const { requireMethod, redirect, safeError } = require("../../lib/http");
const { verifyStateCookie, clearStateCookie, createSession } = require("../../lib/session");
const { exchangeCode, getDiscordUser, missingOAuthConfig } = require("../../lib/discord");
const { query } = require("../../lib/db");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["GET"])) return;
  try {
    const missing = missingOAuthConfig("callback");
    if (missing.length) {
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({
        error: "Configuración OAuth incompleta.",
        missing
      }));
      return;
    }
    const url = new URL(req.url, `https://${req.headers.host}`);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state || !verifyStateCookie(req, state)) {
      clearStateCookie(res);
      redirect(res, "/whitelist.html?auth=invalid");
      return;
    }
    const token = await exchangeCode(code, `https://${req.headers.host}`);
    const profile = await getDiscordUser(token.access_token);
    const result = await query(
      `INSERT INTO users (discord_id, username, global_name, avatar, last_seen_at)
       VALUES ($1,$2,$3,$4,NOW())
       ON CONFLICT (discord_id) DO UPDATE SET
         username=EXCLUDED.username,
         global_name=EXCLUDED.global_name,
         avatar=EXCLUDED.avatar,
         last_seen_at=NOW(),
         updated_at=NOW()
       RETURNING id, discord_id, username, global_name, avatar, role`,
      [profile.id, profile.username, profile.global_name || profile.username, profile.avatar]
    );
    clearStateCookie(res);
    createSession(res, result.rows[0]);
    redirect(res, "/whitelist.html?auth=ok");
  } catch (error) {
    clearStateCookie(res);
    if (error.code === "28P01") {
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({
        error: "Credenciales de PostgreSQL rechazadas.",
        code: "28P01"
      }));
      return;
    }
    res.statusCode = 500;
    res.end(JSON.stringify(safeError(error)));
  }
};
