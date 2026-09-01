const pool = require("../config/db");

async function find(key, widgetId) {
  const result = await pool.query(
    `SELECT idempotency_key, widget_id, submission_id, response, created_at
       FROM submission_idempotency
      WHERE idempotency_key = $1 AND widget_id = $2`,
    [key, widgetId]
  );
  return result.rows[0];
}

// Returns true if this call inserted the row, false if the key already existed
// (another concurrent request won the race).
async function save(key, widgetId, submissionId, response) {
  const result = await pool.query(
    `INSERT INTO submission_idempotency (idempotency_key, widget_id, submission_id, response)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (idempotency_key, widget_id) DO NOTHING`,
    [key, widgetId, submissionId, response]
  );
  return result.rowCount === 1;
}

module.exports = { find, save };
