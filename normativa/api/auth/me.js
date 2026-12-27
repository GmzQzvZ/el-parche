const { requireMethod, sendJson, safeError } = require("../lib/http");
const { requireUser } = require("../lib/session");

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, ["GET"])) return;
  try {
    const user = await requireUser(req, res);
    if (!user) {
      sendJson(res, 401, { authenticated: false });
      return;
    }
    sendJson(res, 200, {
      authenticated: true,
      user: {
        id: user.id,
        discordId: user.discord_id,
        username: user.username,
        globalName: user.global_name,
        avatar: user.avatar
      }
    });
  } catch (error) {
    sendJson(res, 500, safeError(error));
  }
};
