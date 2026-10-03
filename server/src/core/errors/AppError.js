// Error with an HTTP status; the error handler in app.js sends err.status and err.message
export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
  }
}
