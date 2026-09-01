require("dotenv").config();

const { createApp } = require("./app");
const { env, assertRequiredForServer } = require("./config/env");
const pool = require("./config/db");

assertRequiredForServer();

const app = createApp();

const server = app.listen(env.port, "0.0.0.0", () => {
  console.log(`API listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

async function shutdown(signal) {
  console.log(`\n${signal} received – shutting down`);
  server.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
  // Don't hang forever if connections are stuck.
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
