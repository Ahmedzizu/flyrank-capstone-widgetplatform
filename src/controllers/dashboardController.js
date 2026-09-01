const widgetModel = require("../models/widgetModel");
const submissionModel = require("../models/submissionModel");

// GET /dashboard/stats
async function stats(req, res) {
  const ownerId = req.user.id;

  const [perWidget, geo, byDay] = await Promise.all([
    submissionModel.countsPerWidget(ownerId),
    submissionModel.geoBreakdown(ownerId),
    submissionModel.countsByDay(ownerId, 30)
  ]);

  const total = perWidget.reduce((sum, row) => sum + row.submissions, 0);

  res.status(200).json({
    stats: {
      total_submissions: total,
      widgets: perWidget.length,
      per_widget: perWidget,
      geo_breakdown: geo,
      submissions_by_day: byDay
    }
  });
}

// GET /dashboard/submissions
async function allSubmissions(req, res) {
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  const submissions = await submissionModel.listByOwner(req.user.id, limit);
  res.status(200).json({ submissions });
}

// GET /dashboard/widgets/:widgetId/submissions
async function widgetSubmissions(req, res) {
  // Prove ownership first so a missing widget is a clean 404, not an empty 200.
  const widget = await widgetModel.getOwned(req.params.widgetId, req.user.id);
  if (!widget) return res.status(404).json({ error: "Widget not found" });

  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const submissions = await submissionModel.listByWidgetForOwner(
    req.params.widgetId,
    req.user.id,
    limit
  );
  res.status(200).json({ widget_id: widget.id, submissions });
}

module.exports = { stats, allSubmissions, widgetSubmissions };
