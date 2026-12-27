const { requireMethod, parseJson, sendJson, safeError } = require("../lib/http");
const { requireAdmin } = require("../lib/session");
const { query } = require("../lib/db");

module.exports = async function handler(req, res) {
  if (!["GET", "POST", "DELETE"].includes(req.method)) {
    return requireMethod(req, res, ["GET", "POST", "DELETE"]);
  }
  try {
    const admin = await requireAdmin(req, res, ["admin"]);
    if (!admin) {
      sendJson(res, 403, { error: "Permisos insuficientes." });
      return;
    }
    if (req.method === "GET") {
      const result = await query(
        `SELECT ar.discord_id,ar.role,ar.created_at,u.username,u.global_name
         FROM admin_roles ar LEFT JOIN users u ON u.discord_id=ar.discord_id
         ORDER BY ar.created_at DESC`
      );
      sendJson(res, 200, { roles: result.rows });
      return;
    }
    const body = await parseJson(req);
    if (!/^\d+$/.test(String(body.discordId || ""))) {
      sendJson(res, 400, { error: "Discord ID no válido." });
      return;
    }
    if (req.method === "DELETE") {
      await query("DELETE FROM admin_roles WHERE discord_id=$1", [body.discordId]);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (!["admin", "reviewer"].includes(body.role)) {
      sendJson(res, 400, { error: "Rol no válido." });
      return;
    }
    await query(
      `INSERT INTO admin_roles (discord_id,role,granted_by)
       VALUES ($1,$2,$3)
       ON CONFLICT (discord_id) DO UPDATE SET role=EXCLUDED.role`,
      [body.discordId, body.role, admin.discord_id]
    );
    sendJson(res, 200, { ok: true });
  } catch (error) {
    sendJson(res, 400, safeError(error));
  }
};
