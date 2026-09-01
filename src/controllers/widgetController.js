const widgetModel = require("../models/widgetModel");
const { env } = require("../config/env");
const { validateWidgetCreate, validateWidgetUpdate } = require("../services/validation");

function buildSnippet(widgetId) {
  const url = `${env.publicBaseUrl}/widget.v${env.widgetBundleVersion}.js?id=${widgetId}`;
  return `<script src="${url}" async></script>`;
}

async function list(req, res) {
  const widgets = await widgetModel.listByOwner(req.user.id);
  res.status(200).json({ widgets });
}

async function getOne(req, res) {
  const widget = await widgetModel.getOwned(req.params.id, req.user.id);
  if (!widget) return res.status(404).json({ error: "Widget not found" });
  res.status(200).json({ widget });
}

async function create(req, res) {
  const { valid, errors, value } = validateWidgetCreate(req.body || {});
  if (!valid) return res.status(400).json({ errors });

  const widget = await widgetModel.create(req.user.id, value);
  res.status(201).json({
    widget,
    embed: { snippet: buildSnippet(widget.id) }
  });
}

async function update(req, res) {
  const { valid, errors, value } = validateWidgetUpdate(req.body || {});
  if (!valid) return res.status(400).json({ errors });

  const widget = await widgetModel.update(req.params.id, req.user.id, value);
  if (!widget) return res.status(404).json({ error: "Widget not found" });
  res.status(200).json({ widget });
}

async function remove(req, res) {
  const deleted = await widgetModel.remove(req.params.id, req.user.id);
  if (!deleted) return res.status(404).json({ error: "Widget not found" });
  res.status(204).end();
}

// Authenticated: the owner fetches the one-line embed snippet for their widget.
async function snippet(req, res) {
  const widget = await widgetModel.getOwned(req.params.id, req.user.id);
  if (!widget) return res.status(404).json({ error: "Widget not found" });
  res.status(200).json({
    widget_id: widget.id,
    script_url: `${env.publicBaseUrl}/widget.v${env.widgetBundleVersion}.js?id=${widget.id}`,
    snippet: buildSnippet(widget.id)
  });
}

module.exports = { list, getOne, create, update, remove, snippet, buildSnippet };
