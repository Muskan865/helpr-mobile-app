// An error whose message is safe to show to the user.
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Express error handler: known errors keep their message, anything else is
// logged and hidden so database details never reach the client.
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof HttpError) {
    return res.status(err.status).json({ message: err.message });
  }
  // Malformed or oversized bodies rejected by express.json()
  if (err.expose && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ message: 'Invalid request' });
  }

  console.error(`${req.method} ${req.path} failed:`, err);
  return res.status(500).json({ message: 'Something went wrong. Please try again.' });
}

module.exports = { HttpError, errorHandler };
