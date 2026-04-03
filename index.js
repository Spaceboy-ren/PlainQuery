require("dotenv").config();
const express = require("express");
const axios = require("axios");
const { Pool } = require("pg");

const app = express();
app.use(express.json());

const cors = require("cors");
app.use(cors());

// DB
const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
});

// 🔹 Schema extraction
async function getSchema() {
  const query = `
    SELECT 
      c.table_name, 
      c.column_name, 
      c.data_type, 
      c.is_nullable,
      tc.constraint_type,
      ccu.table_name AS foreign_table,
      ccu.column_name AS foreign_column
    FROM information_schema.columns c

    LEFT JOIN information_schema.key_column_usage kcu 
      ON c.table_name = kcu.table_name 
      AND c.column_name = kcu.column_name
      AND c.table_schema = kcu.table_schema

    LEFT JOIN information_schema.table_constraints tc 
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_name = c.table_name
      AND tc.table_schema = c.table_schema

    LEFT JOIN information_schema.referential_constraints rc
      ON tc.constraint_name = rc.constraint_name
      AND tc.table_schema = rc.constraint_schema

    LEFT JOIN information_schema.key_column_usage ccu
      ON ccu.constraint_name = rc.unique_constraint_name
      AND ccu.constraint_schema = rc.unique_constraint_schema
      AND ccu.ordinal_position = kcu.position_in_unique_constraint

    WHERE c.table_schema = 'public'
      AND c.table_name NOT LIKE 'pg_%'
      AND c.table_name NOT LIKE 'sql_%'

    ORDER BY c.table_name, c.ordinal_position;
  `;

  const { rows } = await pool.query(query);

  const tables = {};
  const relationships = new Set();

  rows.forEach(row => {
    if (!tables[row.table_name]) tables[row.table_name] = {};

    if (!tables[row.table_name][row.column_name]) {
      tables[row.table_name][row.column_name] = {
        type: row.data_type,
        isNullable: row.is_nullable === 'YES',
        constraints: new Set()
      };
    }

    const col = tables[row.table_name][row.column_name];

    if (row.constraint_type === 'PRIMARY KEY') {
      col.constraints.add('PK');
    }
    if (row.constraint_type === 'FOREIGN KEY' && row.foreign_table) {
      col.constraints.add(`FK->${row.foreign_table}.${row.foreign_column}`);
      relationships.add(`${row.table_name}.${row.column_name} -> ${row.foreign_table}.${row.foreign_column}`);
    }
  });

  const schemaText = Object.entries(tables)
    .map(([tableName, columns]) => {
      const colTexts = Object.entries(columns).map(([colName, info]) => {
        let desc = `${colName} (${info.type})`;
        if (!info.isNullable) {
          desc += ` NOT NULL`;
        }
        if (info.constraints.size > 0) {
          desc += ` [${Array.from(info.constraints).join(', ')}]`;
        }
        return desc;
      });
      return `${tableName}(\n  ${colTexts.join(',\n  ')}\n)`;
    })
    .join('\n\n');

  const relationText = relationships.size
    ? `\n\nRelationships:\n${Array.from(relationships).map(r => `- ${r}`).join('\n')}`
    : '';

  return schemaText + relationText;
}

// 🔹 Prompt
function buildPrompt(schema, question, error = "") {
  return `
You are a strict PostgreSQL SELECT query generator.

Rules:
- Output ONLY one valid PostgreSQL query
- No explanations, no comments, no markdown, no code fences
- Use ONLY tables and columns present in the schema
- Use the Relationships section for joins
- Do NOT guess missing columns, tables, or joins
- Prefer explicit column names over SELECT *
- Use proper JOIN conditions
- Use GROUP BY when aggregation is used
- Use HAVING for filtering aggregated results
- Use IS NULL / IS NOT NULL correctly
- Use window functions when the task asks for ranking, top-N per group, or similar
- Window functions (e.g., SUM(...) OVER (...)) cannot be used in WHERE. Use a subquery or CTE to compute them first, then filter in an outer query.
- Ensure the query is syntactically valid PostgreSQL

LIMIT rules:
- Add LIMIT 50 only for raw row queries
- Do NOT add LIMIT for queries that use aggregation, GROUP BY, HAVING, EXISTS, or NOT EXISTS
- If the question asks for top N or first N, use the requested limit

Schema:
${schema}

${error ? `Previous query failed with error:
${error}
Fix the query accordingly.` : ""}

Task:
Convert the following natural language question into a SQL query.

Question:
${question}

SQL:
`;
}
// 🔹 LLM call
async function generateSQL(prompt) {
  const res = await axios.post("http://localhost:11434/api/generate", {
    model: "deepseek-coder:6.7b",
    prompt: prompt,
    stream: false,
  });

  let sql = res.data.response.trim();
  // Strip markdown formatting if present
  sql = sql.replace(/^```sql\s*/i, '').replace(/```\s*$/i, '').trim();
  return sql;
}

// 🔹 Safety
function validateSQL(sql) {
  const forbidden = ["DELETE", "DROP", "UPDATE", "INSERT", "ALTER"];
  const upper = sql.toUpperCase();

  if (!upper.startsWith("SELECT") && !upper.startsWith("WITH")) {
    throw new Error("Only SELECT or WITH allowed");
  }

  for (let word of forbidden) {
    if (upper.includes(word)) {
      throw new Error(`Unsafe query containing forbidden word: ${word}`);
    }
  }
}

// 🔹 Main logic (retry loop)
async function runQuery(question) {
  const schema = await getSchema();
  console.log(schema);
  console.log("Schema retrieved successfully.");
  let error = "";

  for (let i = 0; i < 5; i++) {
    console.log(`\n--- Attempt ${i + 1} of 5 ---`);
    try {
      const prompt = buildPrompt(schema, question, error);
      const sql = await generateSQL(prompt);

      console.log("SQL generated:\n" + sql);

      validateSQL(sql);

      console.log("Executing query...");
      const result = await pool.query(sql);

      console.log("✅ SQL query executed successfully!");
      return { sql, data: result.rows };

    } catch (err) {
      console.log(`❌ Error on attempt ${i + 1}:`, err.message);
      error = err.message;
      if (i < 2) console.log("Retrying now...");
    }
  }

  console.log("❌ Failed to generate a valid SQL query after 3 retries.");
  throw new Error("Failed after retries");
}

// 🔹 API
app.post("/query", async (req, res) => {
  try {
    const { question } = req.body;
    const result = await runQuery(question);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 🔹 Start server
app.listen(3000, () => {
  console.log("Server running on port 3000");
});