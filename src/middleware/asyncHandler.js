// Wrap an async route handler so a rejected promise is forwarded to the
// central error handler instead of crashing the process / hanging the request.
module.exports = function asyncHandler(fn) {
  return function (req, res, next) {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};
