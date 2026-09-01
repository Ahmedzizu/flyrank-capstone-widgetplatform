const { isUuid } = require("../services/validation");

// Reject a malformed :id / :widgetId before it reaches the DB (where a bad
// UUID would raise a 500). Bad param => clean 400 JSON.
module.exports = function validateUuidParam(name) {
  return function (req, res, next) {
    if (!isUuid(req.params[name])) {
      return res.status(400).json({ error: `${name} must be a valid UUID` });
    }
    next();
  };
};
