// Error classes: services throw these, the error handler turns them into HTTP responses
// details (optional): the full list behind a short message, e.g. every slot that still has students;
// the response carries it as `details` so a screen can show the summary and the list on request
export class AppError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    if (Array.isArray(details) && details.length) this.details = details;
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Not found') {
    super(404, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Forbidden') {
    super(403, message);
  }
}

export class ConflictError extends AppError {
  constructor(message = 'Conflict', details = null) {
    super(409, message, details);
  }
}
