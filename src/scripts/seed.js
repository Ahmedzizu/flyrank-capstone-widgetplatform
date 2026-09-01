require("dotenv").config();

const bcrypt = require("bcryptjs");
const pool = require("../config/db");

// Idempotent-ish demo data: two tenants so multi-tenant isolation can be shown.
async function seed() {
  await pool.query("DELETE FROM users WHERE email IN ($1, $2)", [
    "admin@example.com",
    "other@example.com"
  ]); // cascades to widgets + submissions

  const hash = await bcrypt.hash("password123", 12);

  const tenants = [
    { email: "admin@example.com", widgets: ["signup_form", "contact_form", "popover"] },
    { email: "other@example.com", widgets: ["cta"] }
  ];

  for (const tenant of tenants) {
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id`,
      [tenant.email, hash]
    );
    const ownerId = rows[0].id;

    for (const type of tenant.widgets) {
      const w = await pool.query(
        `INSERT INTO widgets (owner_id, type, title, description, button_text)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [ownerId, type, `Demo ${type}`, `A demo ${type} widget`, "Submit"]
      );
      const widgetId = w.rows[0].id;

      const countries = ["Germany", "Egypt", "United States", "Japan", null];
      for (let i = 0; i < 5; i++) {
        const country = countries[i % countries.length];
        await pool.query(
          `INSERT INTO submissions
             (widget_id, name, email, message, ip_address, country, city, geo_status, geo_source)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            widgetId,
            `Visitor ${i + 1}`,
            `visitor${i + 1}@example.com`,
            `Demo message ${i + 1}`,
            `203.0.113.${10 + i}`,
            country,
            country ? "Demo City" : null,
            country ? "enriched" : "unavailable",
            country ? "seed" : null
          ]
        );
      }
    }
    console.log(`seeded ${tenant.email} with ${tenant.widgets.length} widget(s)`);
  }

  console.log("\nLogin with:  admin@example.com / password123   (tenant A)");
  console.log("             other@example.com / password123   (tenant B)");
  await pool.end();
}

seed().catch((err) => {
  console.error("seeding failed:", err);
  process.exit(1);
});
