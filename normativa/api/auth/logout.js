const { requireMethod, sendJson } = require("../lib/http");
const { clearSession } = require("../lib/session");

module.exports = function handler(req, res) {
  if (!requireMethod(req, res, ["POST"])) return;
  clearSession(res);
  sendJson(res, 200, { ok: true });
};
