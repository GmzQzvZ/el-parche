require("dotenv").config();
const { Pool } = require("pg");
const questions = require("./questions");

const connectionString = process.env.POSTGRES_URL || process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error("Falta POSTGRES_URL o DATABASE_URL.");
}

const pool = new Pool({
  connectionString,
  ssl: process.env.PGSSLMODE === "disable" ? false : { rejectUnauthorized: false }
});

async function seed() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const categories = [
      ["general", "Normativa general"],
      ["civiles", "Civiles"],
      ["policia", "Policía"],
      ["ems", "EMS"],
      ["mecanicos", "Mecánicos"],
      ["zombies", "Zombi"],
      ["conflictos", "Conflictos"]
    ];
    for (const [slug, name] of categories) {
      await client.query(
        "INSERT INTO categories (slug,name) VALUES ($1,$2) ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name",
        [slug, name]
      );
    }

    const modalities = [
      ["fundamentos", "Fundamentos", "Selección equilibrada de fundamentos de roleplay."],
      ["general", "Normativa general", "Selección equilibrada de normativa general."],
      ["practica", "Situaciones prácticas", "Casos situacionales de aplicación."],
      ["criterio", "Interpretación y criterio", "Preguntas de criterio y análisis."]
    ];
    for (const [slug, name, description] of modalities) {
      await client.query(
        `INSERT INTO modalities (slug,name,description)
         VALUES ($1,$2,$3)
         ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name,description=EXCLUDED.description`,
        [slug, name, description]
      );
    }

    const categoryRows = await client.query("SELECT id, slug FROM categories");
    const categoryBySlug = Object.fromEntries(categoryRows.rows.map((row) => [row.slug, row.id]));
    const modalityRows = await client.query("SELECT id,slug FROM modalities");
    const modalityRecords = modalityRows.rows;

    for (const item of questions) {
      const existing = await client.query(
        "SELECT id FROM questions WHERE prompt=$1",
        [item.prompt]
      );
      let questionId;
      if (existing.rows[0]) {
        questionId = existing.rows[0].id;
        await client.query(
          `UPDATE questions SET category_id=$1,prompt=$2,type=$3,options=$4,
           correct_options=$5,points=$6,difficulty=$7,normative_reference=$8,active=true,updated_at=NOW()
           WHERE id=$9`,
          [
            categoryBySlug[item.category],
            item.prompt,
            item.type,
            JSON.stringify(item.options.map((text, index) => ({
              id: String.fromCharCode(97 + index),
              text
            }))),
            JSON.stringify(item.correctOptions),
            6.67,
            item.difficulty,
            item.normativeReference,
            questionId
          ]
        );
      } else {
        const inserted = await client.query(
          `INSERT INTO questions (category_id,prompt,type,options,correct_options,points,difficulty,normative_reference)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            categoryBySlug[item.category],
            item.prompt,
            item.type,
            JSON.stringify(item.options.map((text, index) => ({
              id: String.fromCharCode(97 + index),
              text
            }))),
            JSON.stringify(item.correctOptions),
            6.67,
            item.difficulty,
            item.normativeReference
          ]
        );
        questionId = inserted.rows[0].id;
      }
      const applicable = modalityRecords.filter((modality) => {
        if (modality.slug === "fundamentos") return true;
        if (modality.slug === "policia") return ["general", "policia"].includes(item.category);
        if (modality.slug === "ems") return ["general", "ems"].includes(item.category);
        if (modality.slug === "mecanicos") return ["general", "mecanicos"].includes(item.category);
        return ["general", "fundamentos", "practica", "criterio"].includes(modality.slug);
      });
      for (const modality of applicable) {
        await client.query(
          "INSERT INTO question_modalities (question_id,modality_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
          [questionId, modality.id]
        );
      }
    }

    await client.query(
      `INSERT INTO settings (key,value) VALUES
       ('exam', '{"questionCount":25,"timeLimitSeconds":1800,"minScore":80,"attemptLimit":3,"cooldownSeconds":3600,"supervisionRules":{"desktopResizeStrict":true,"mobileResizeStrict":false}}')
       ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`
    );
    await client.query("COMMIT");
    console.log(`Banco inicial cargado: ${questions.length} preguntas.`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

seed().catch((error) => {
  console.error("Seed fallido:", error.code || error.name || "Unknown");
  process.exitCode = 1;
});
