const pool = require("../config/db");

async function create({ widgetId, name, email, message, ipAddress, geo }) {
  const result = await pool.query(
    `INSERT INTO submissions
       (widget_id, name, email, message, ip_address, country, city, geo_status, geo_source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, widget_id, name, email, message, ip_address,
               country, city, geo_status, geo_source, created_at`,
    [
      widgetId,
      name,
      email,
      message,
      ipAddress || null,
      geo.country || null,
      geo.city || null,
      geo.status || "unavailable",
      geo.source || null
    ]
  );
  return result.rows[0];
}

// Tenant-scoped: the widget must belong to ownerId or nothing comes back.
async function listByWidgetForOwner(widgetId, ownerId, limit = 100) {
  const result = await pool.query(
    `SELECT s.id, s.name, s.email, s.message, s.ip_address,
            s.country, s.city, s.geo_status, s.created_at
       FROM submissions s
       JOIN widgets w ON w.id = s.widget_id
      WHERE s.widget_id = $1 AND w.owner_id = $2
      ORDER BY s.created_at DESC
      LIMIT $3`,
    [widgetId, ownerId, limit]
  );
  return result.rows;
}

async function listByOwner(ownerId, limit = 200) {
  const result = await pool.query(
    `SELECT s.id, s.widget_id, w.title AS widget_title, s.name, s.email, s.message,
            s.ip_address, s.country, s.city, s.geo_status, s.created_at
       FROM submissions s
       JOIN widgets w ON w.id = s.widget_id
      WHERE w.owner_id = $1
      ORDER BY s.created_at DESC
      LIMIT $2`,
    [ownerId, limit]
  );
  return result.rows;
}

// --- Dashboard aggregation queries (done in SQL, not JS loops) ---

async function countsPerWidget(ownerId) {
  const result = await pool.query(
    `SELECT w.id AS widget_id, w.title, w.type, COUNT(s.id)::int AS submissions
       FROM widgets w
       LEFT JOIN submissions s ON s.widget_id = w.id
      WHERE w.owner_id = $1
      GROUP BY w.id, w.title, w.type
      ORDER BY submissions DESC, w.created_at DESC`,
    [ownerId]
  );
  return result.rows;
}

async function geoBreakdown(ownerId) {
  const result = await pool.query(
    `SELECT COALESCE(s.country, 'Unknown') AS country, COUNT(*)::int AS submissions
       FROM submissions s
       JOIN widgets w ON w.id = s.widget_id
      WHERE w.owner_id = $1
      GROUP BY 1
      ORDER BY submissions DESC`,
    [ownerId]
  );
  return result.rows;
}

async function countsByDay(ownerId, days = 30) {
  const result = await pool.query(
    `SELECT date_trunc('day', s.created_at)::date AS day, COUNT(*)::int AS submissions
       FROM submissions s
       JOIN widgets w ON w.id = s.widget_id
      WHERE w.owner_id = $1
        AND s.created_at > NOW() - ($2 || ' days')::interval
      GROUP BY 1
      ORDER BY 1`,
    [ownerId, String(days)]
  );
  return result.rows;
}

module.exports = {
  create,
  listByWidgetForOwner,
  listByOwner,
  countsPerWidget,
  geoBreakdown,
  countsByDay
};
