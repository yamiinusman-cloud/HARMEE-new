export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const validation = (message, field) =>
  new AppError(400, 'VALIDATION_ERROR', message, field ? { field } : undefined);

export const unauthenticated = () =>
  new AppError(401, 'UNAUTHENTICATED', 'A valid session is required.');

export const conflict = (code, message) => new AppError(409, code, message);

export const notAllowed = (code, message) => new AppError(403, code, message);
