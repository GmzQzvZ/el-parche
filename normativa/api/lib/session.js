const crypto = require("node:crypto");
const { query } = require("./db");
const { getCookie, setCookie, clearCookie } = require("./http");

const COOKIE_NAME = "ep_session";
const STATE_COOKIE_NAME = "ep_oauth_state";

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) {
    throw new Error("SESSION_SECRET debe tener al menos 32 caracteres.");
  }
  return value;
}

function sign(value) {
  const signature = crypto.createHmac("sha256", secret()).update(value).digest("base64url");
  return `${value}.${signature}`;
}

function verify(signed) {
  if (!signed || !signed.includes(".")) return null;
  const [value, signature] = signed.split(".");
  const expected = crypto.createHmac("sha256", secret()).update(value).digest("base64url");
  if (signature.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function encode(payload) {
  const value = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return sign(value);
}

function createStateCookie(res, state) {
  setCookie(res, STATE_COOKIE_NAME, sign(state), {
    maxAge: 600,
    sameSite: "Lax"
  });
}

function verifyStateCookie(req, state) {
  const signed = getCookie(req, STATE_COOKIE_NAME);
  if (!signed || !signed.includes(".")) return false;
  const [value, signature] = signed.split(".");
  const expected = crypto.createHmac("sha256", secret()).update(value).digest("base64url");
  if (signature.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  return value === state;
}

function clearStateCookie(res) {
  clearCookie(res, STATE_COOKIE_NAME);
}

function createSession(res, user) {
  const payload = {
    uid: user.id,
    discordId: user.discord_id,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 7
  };
  setCookie(res, COOKIE_NAME, encode(payload), {
    maxAge: 60 * 60 * 24 * 7,
    sameSite: "Lax"
  });
}

function readSession(req) {
  const signed = getCookie(req, COOKIE_NAME);
  const payload = verify(signed);
  if (!payload || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

async function requireUser(req, res) {
  const session = readSession(req);
  if (!session) {
    return null;
  }
  const result = await query(
    "SELECT id, discord_id, username, global_name, avatar, role FROM users WHERE id=$1",
    [session.uid]
  );
  return result.rows[0] || null;
}

async function requireAdmin(req, res, allowedRoles = ["admin", "reviewer"]) {
  const user = await requireUser(req, res);
  if (!user) return null;
  const envIds = (process.env.ADMIN_DISCORD_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  if (envIds.includes(user.discord_id)) {
    return { ...user, role: "admin" };
  }
  const roleResult = await query(
    "SELECT role FROM admin_roles WHERE discord_id=$1",
    [user.discord_id]
  );
  if (
    roleResult.rows[0] &&
    allowedRoles.includes(roleResult.rows[0].role)
  ) {
    return { ...user, role: roleResult.rows[0].role };
  }
  return null;
}

function clearSession(res) {
  clearCookie(res, COOKIE_NAME);
}

module.exports = {
  createStateCookie,
  verifyStateCookie,
  clearStateCookie,
  createSession,
  readSession,
  requireUser,
  requireAdmin,
  clearSession
};
