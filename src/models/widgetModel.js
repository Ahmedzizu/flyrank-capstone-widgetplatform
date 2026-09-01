const pool = require("../config/db");

const COLUMNS =
  "id, owner_id, type, title, description, button_text, enabled, created_at, updated_at";

async function listByOwner(ownerId) {
  const result = await pool.query(
    `SELECT ${COLUMNS} FROM widgets WHERE owner_id = $1 ORDER BY created_at DESC`,
    [ownerId]
  );
  return result.rows;
}

// Tenant-scoped read: only returns the row if this owner owns it.
async function getOwned(id, ownerId) {
  const result = await pool.query(
    `SELECT ${COLUMNS} FROM widgets WHERE id = $1 AND owner_id = $2`,
    [id, ownerId]
  );
  return result.rows[0];
}

// Public read for widget delivery (config endpoint). No owner scoping –
// anyone on the internet may load an enabled widget's config.
async function getPublic(id) {
  const result = await pool.query(
    `SELECT id, type, title, description, button_text, enabled FROM widgets WHERE id = $1`,
    [id]
  );
  return result.rows[0];
}

async function create(ownerId, { type, title, description, button_text }) {
  const result = await pool.query(
    `INSERT INTO widgets (owner_id, type, title, description, button_text)
     VALUES ($1, $2, $3, $4, COALESCE($5, 'Submit'))
     RETURNING ${COLUMNS}`,
    [ownerId, type, title, description || null, button_text || null]
  );
  return result.rows[0];
}

// Partial update – only the provided fields change (COALESCE keeps the rest).
async function update(id, ownerId, fields) {
  const result = await pool.query(
    `UPDATE widgets SET
       type        = COALESCE($1, type),
       title       = COALESCE($2, title),
       description  = COALESCE($3, description),
       button_text = COALESCE($4, button_text),
       enabled     = COALESCE($5, enabled),
       updated_at  = NOW()
     WHERE id = $6 AND owner_id = $7
     RETURNING ${COLUMNS}`,
    [
      fields.type ?? null,
      fields.title ?? null,
      fields.description ?? null,
      fields.button_text ?? null,
      typeof fields.enabled === "boolean" ? fields.enabled : null,
      id,
      ownerId
    ]
  );
  return result.rows[0];
}

async function remove(id, ownerId) {
  const result = await pool.query(
    `DELETE FROM widgets WHERE id = $1 AND owner_id = $2 RETURNING id`,
    [id, ownerId]
  );
  return result.rows[0];
}

module.exports = { listByOwner, getOwned, getPublic, create, update, remove };
