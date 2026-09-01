const { Pool } = require("pg");

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is not set. Copy .env.example to .env and fill it in.");
}

// One shared pool for the whole process. Every model imports this – never
// create a second Pool, or connections leak and transactions get confusing.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PG_POOL_MAX || 10),
  idleTimeoutMillis: 30000
});

pool.on("error", (err) => {
  console.error("[db] unexpected error on idle client", err);
});

module.exports = pool;
