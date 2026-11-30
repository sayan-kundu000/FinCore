export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, 'ERR_VALIDATION', message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = 'Authentication required', code = 'ERR_UNAUTHORIZED') {
    super(401, code, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'Insufficient permissions for this resource', code = 'ERR_FORBIDDEN') {
    super(403, code, message);
  }
}

export class ReauthRequiredError extends AppError {
  constructor(message = 'Sensitive action requires recent password reauthentication') {
    super(403, 'ERR_REAUTH_REQUIRED', message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = 'Requested resource was not found') {
    super(404, 'ERR_NOT_FOUND', message);
  }
}

export class ConflictError extends AppError {
  constructor(code: string, message: string, details?: unknown) {
    super(409, code, message, details);
  }
}

export class InsufficientFundsError extends AppError {
  constructor(message = 'Available wallet balance is insufficient for this operation', details?: unknown) {
    super(422, 'ERR_INSUFFICIENT_FUNDS', message, details);
  }
}

export class UnprocessableError extends AppError {
  constructor(code: string, message: string, details?: unknown) {
    super(422, code, message, details);
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(message = 'Dependent service temporarily unavailable', details?: unknown) {
    super(503, 'ERR_SERVICE_UNAVAILABLE', message, details);
  }
}
