const crypto = require("node:crypto");
const { requireMethod, getBaseUrl, redirect, safeError } = require("../../lib/http");
const { createStateCookie } = require("../../lib/session");
const { discordAuthorizeUrl, missingOAuthConfig } = require("../../lib/discord");
const { checkRateLimit, getIp } = require("../../lib/rate-limit");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["GET"])) return;
  try {
    const missing = missingOAuthConfig("start");
    if (missing.length) {
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({
        error: "Configuración OAuth incompleta.",
        missing
      }));
      return;
    }
    if (!(await checkRateLimit(`oauth-start:${getIp(req)}`, 10))) {
      res.statusCode = 429;
      res.end("Demasiadas solicitudes.");
      return;
    }
    const state = crypto.randomBytes(24).toString("base64url");
    createStateCookie(res, state);
    redirect(res, discordAuthorizeUrl(getBaseUrl(req), state));
  } catch (error) {
    res.statusCode = 500;
    res.end(JSON.stringify(safeError(error)));
  }
};
