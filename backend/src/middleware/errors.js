// Consistent JSON errors: { error: { code, message, fields? } }

export class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    if (fields) this.fields = fields;
  }
}

export const badRequest = (message, fields) => new HttpError(400, "VALIDATION_ERROR", message, fields);
export const unauthorized = (message = "Please sign in") => new HttpError(401, "UNAUTHENTICATED", message);
export const forbidden = (message = "You do not have permission to do this") => new HttpError(403, "FORBIDDEN", message);
export const notFoundError = (what = "Resource") => new HttpError(404, "NOT_FOUND", `${what} not found`);
export const conflict = (message, code = "CONFLICT") => new HttpError(409, code, message);

// Wrap async route handlers so rejected promises reach the error handler (Express 4).
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function notFound(req, res) {
  res.status(404).json({ error: { code: "NOT_FOUND", message: `Route ${req.method} ${req.originalUrl} not found` } });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let status = err.status || 500;
  let code = err.code || "SERVER_ERROR";
  let message = err.message || "Unexpected error";
  let fields = err.fields;

  if (err.name === "ValidationError" && err.errors) { // mongoose validation
    status = 400; code = "VALIDATION_ERROR"; message = "Invalid data";
    fields = Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message]));
  } else if (err.name === "CastError") {
    status = 400; code = "VALIDATION_ERROR"; message = `Invalid value for ${err.path}`;
  } else if (err.code === 11000) {
    status = 409; code = "DUPLICATE"; message = "A record with the same unique value already exists";
  }
  if (typeof code !== "string") code = "SERVER_ERROR";
  if (status >= 500) {
    console.error("[api] error", err);
    if (process.env.NODE_ENV === "production") message = "Unexpected server error";
  }
  res.status(status).json({ error: { code, message, ...(fields ? { fields } : {}) } });
}
