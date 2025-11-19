// CREATE EXTENSION IF NOT EXISTS pg_trgm;

// CREATE EXTENSION IF NOT EXISTS vector;

// ALTER TABLE product
//   DROP COLUMN IF EXISTS embedding;

// ALTER TABLE product
//   ADD COLUMN embedding vector(1536);

import "dotenv/config";
import OpenAI from "openai";
import pg from "pg";

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY!,
});

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

async function main() {
  const client = await pool.connect();

  try {
    console.log(process.env.DATABASE_URL);

    const { rows } = await client.query(
      `SELECT id, title, description
       FROM product
       WHERE embedding IS NULL`,
    );

    console.log(`Embedding ${rows.length} products...`);

    for (const row of rows) {
      const text = `${row.title ?? ""} ${row.description ?? ""}`.trim();
      if (!text) continue;

      const resp = await openai.embeddings.create({
        model: "text-embedding-3-small",
        input: text,
      });

      const embedding = resp.data[0].embedding; // number[]

      // pgvector expects: [0.1, 0.2, ...]
      const vecLiteral = `[${embedding.join(",")}]`;

      await client.query(
        `UPDATE product SET embedding = $1::vector WHERE id = $2`,
        [vecLiteral, row.id],
      );
    }

    console.log("DONE");
  } catch (err) {
    console.error("Embedding error:", err);
  } finally {
    client.release();
    await pool.end();
  }
}

main();
