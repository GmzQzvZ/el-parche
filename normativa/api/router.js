const routes = [
  ["admin/attempts", require("./admin/attempts")],
  ["admin/candidates", require("./admin/candidates")],
  ["admin/questions", require("./admin/questions")],
  ["admin/review", require("./admin/review")],
  ["admin/roles", require("./admin/roles")],
  ["admin/settings", require("./admin/settings")],
  ["admin/stats", require("./admin/stats")],
  ["auth/logout", require("./auth/logout")],
  ["auth/me", require("./auth/me")],
  ["auth/discord/callback", require("./auth/discord/callback")],
  ["auth/discord/start", require("./auth/discord/start")],
  ["exams/config", require("./exams/config")],
  ["exams/history", require("./exams/history")],
  ["exams/start", require("./exams/start")],
  ["exams/:attemptId/answer", require("./exams/[attemptId]/answer")],
  ["exams/:attemptId/invalidate", require("./exams/[attemptId]/invalidate")],
  ["exams/:attemptId/submit", require("./exams/[attemptId]/submit")]
];

module.exports = async function handler(req, res) {
  const route = String(req.query?.route || "").replace(/^\/+|\/+$/g, "");

  for (const [pattern, routeHandler] of routes) {
    const expected = pattern.split("/");
    const actual = route.split("/");
    if (expected.length !== actual.length) continue;

    const params = {};
    const matches = expected.every((part, index) => {
      if (part.startsWith(":")) {
        params[part.slice(1)] = decodeURIComponent(actual[index]);
        return true;
      }
      return part === actual[index];
    });
    if (!matches) continue;

    req.query = { ...req.query, ...params };
    await routeHandler(req, res);
    return;
  }

  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ error: "Ruta API no encontrada." }));
};
