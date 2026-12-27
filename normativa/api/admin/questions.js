const { requireMethod, parseJson, sendJson, safeError } = require("../lib/http");
const { requireAdmin } = require("../lib/session");
const { query, withTransaction } = require("../lib/db");

function validateQuestion(body) {
  if (!body.prompt || !body.normativeReference || !body.categoryId) {
    throw new Error("Datos incompletos.");
  }
  if (!["single", "multi", "open"].includes(body.type)) {
    throw new Error("Tipo de pregunta no válido.");
  }
  if (body.type !== "open" && (!Array.isArray(body.options) || body.options.length < 2)) {
    throw new Error("Se requieren al menos dos opciones.");
  }
  const points = Number(body.points);
  if (!Number.isFinite(points) || points < 0 || points > 100) {
    throw new Error("Puntuación no válida.");
  }
  if (!Array.isArray(body.modalityIds) || body.modalityIds.some((id) => !Number.isInteger(id))) {
    throw new Error("Modalidades no válidas.");
  }
  if (body.type !== "open" && !Array.isArray(body.correctOptions)) {
    throw new Error("Se requieren respuestas correctas.");
  }
  const ids = (body.options || []).map((option) => option.id);
  if (ids.some((id) => typeof id !== "string" || !/^[a-z0-9_-]+$/i.test(id))) {
    throw new Error("Identificador de opción no válido.");
  }
  if (body.type !== "open" && body.correctOptions.some((id) => !ids.includes(id))) {
    throw new Error("Respuesta correcta no válida.");
  }
  if (body.type === "single" && body.correctOptions.length !== 1) {
    throw new Error("Selección única requiere una respuesta correcta.");
  }
  if (body.type === "multi" && body.correctOptions.length < 2) {
    throw new Error("Selección múltiple requiere varias respuestas.");
  }
}

module.exports = async function handler(req, res) {
  if (!["GET", "POST", "PUT", "DELETE"].includes(req.method)) {
    return requireMethod(req, res, ["GET", "POST", "PUT", "DELETE"]);
  }
  try {
    const admin = await requireAdmin(req, res, ["admin"]);
    if (!admin) {
      sendJson(res, 403, { error: "Permisos insuficientes." });
      return;
    }
    if (req.method === "GET") {
      const result = await query(
        `SELECT q.*,c.name AS category,
         ARRAY_AGG(qm.modality_id) FILTER (WHERE qm.modality_id IS NOT NULL) AS modality_ids
         FROM questions q LEFT JOIN categories c ON c.id=q.category_id
         LEFT JOIN question_modalities qm ON qm.question_id=q.id
         GROUP BY q.id,c.name ORDER BY q.created_at DESC`
      );
      sendJson(res, 200, { questions: result.rows });
      return;
    }
    const body = await parseJson(req);
    validateQuestion(body);
    if (req.method === "DELETE") {
      await query("DELETE FROM questions WHERE id=$1", [body.id]);
      sendJson(res, 200, { ok: true });
      return;
    }
    await withTransaction(async (client) => {
      let questionId = body.id;
      const values = [
        body.categoryId,
        body.prompt,
        body.type,
        JSON.stringify(body.options || []),
        JSON.stringify(body.correctOptions || []),
        Number(body.points || 6.67),
        body.difficulty || "medium",
        body.normativeReference,
        body.active !== false
      ];
      if (req.method === "POST") {
        const inserted = await client.query(
          `INSERT INTO questions
           (category_id,prompt,type,options,correct_options,points,difficulty,normative_reference,active)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          values
        );
        questionId = inserted.rows[0].id;
      } else {
        await client.query(
          `UPDATE questions SET category_id=$1,prompt=$2,type=$3,options=$4,
           correct_options=$5,points=$6,difficulty=$7,normative_reference=$8,
           active=$9,updated_at=NOW() WHERE id=$10`,
          [...values, questionId]
        );
      }
      await client.query("DELETE FROM question_modalities WHERE question_id=$1", [questionId]);
      for (const modalityId of body.modalityIds || []) {
        await client.query(
          "INSERT INTO question_modalities (question_id,modality_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
          [questionId, modalityId]
        );
      }
    });
    sendJson(res, 200, { ok: true });
  } catch (error) {
    sendJson(res, 400, safeError(error));
  }
};
