const { URL } = require("node:url");

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function requireMethod(req, res, allowed) {
  if (!allowed.includes(req.method)) {
    res.setHeader("Allow", allowed.join(", "));
    sendJson(res, 405, { error: "Método no permitido." });
    return false;
  }
  return true;
}

async function parseJson(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  return JSON.parse(raw);
}

function getBaseUrl(req) {
  const configured = process.env.SITE_URL;
  if (configured) return configured.replace(/\/$/, "");
  const protocol = req.headers["x-forwarded-proto"] || "https";
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `${protocol}://${host}`;
}

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader("Location", location);
  res.end();
}

function getCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      return decodeURIComponent(rest.join("="));
    }
  }
  return null;
}

function setCookie(res, name, value, options = {}) {
  const maxAge = options.maxAge === undefined ? "" : `; Max-Age=${options.maxAge}`;
  const secure = options.secure === false ? "" : "; Secure";
  const sameSite = options.sameSite || "Lax";
  const path = options.path || "/";
  const httpOnly = options.httpOnly === false ? "" : "; HttpOnly";
  const cookie = `${name}=${encodeURIComponent(value)}${maxAge}; Path=${path}${httpOnly}${secure}; SameSite=${sameSite}`;
  const existing = res.getHeader("Set-Cookie");
  res.setHeader("Set-Cookie", existing ? [...existing, cookie] : [cookie]);
}

function clearCookie(res, name) {
  setCookie(res, name, "", { maxAge: 0, sameSite: "Lax" });
}

function safeError(error) {
  console.error("API error:", error?.code || error?.name || "Unknown");
  return { error: "No se pudo completar la solicitud." };
}

module.exports = {
  sendJson,
  requireMethod,
  parseJson,
  getBaseUrl,
  redirect,
  getCookie,
  setCookie,
  clearCookie,
  safeError
};
