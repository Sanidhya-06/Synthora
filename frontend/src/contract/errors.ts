export type ErrorCode =
  | "CONTRACT_VIOLATION"
  | "PLAN_ERROR"
  | "CODER_ERROR"
  | "BUILD_ERROR"
  | "RUNTIME_ERROR"
  | "PROVIDER_ERROR"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "CANCELLED"
  | "INTERNAL";

export class AppError extends Error {
  public code: ErrorCode;
  public details?: Record<string, unknown>;
  public cause?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
    cause?: unknown,
  ) {
    super(message);
    this.code = code;
    this.details = details;
    this.cause = cause;
    this.name = "AppError";
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  CONTRACT_VIOLATION: 400,
  PLAN_ERROR: 422,
  CODER_ERROR: 500,
  BUILD_ERROR: 500,
  RUNTIME_ERROR: 500,
  PROVIDER_ERROR: 502,
  RATE_LIMITED: 429,
  TIMEOUT: 504,
  CANCELLED: 499,
  INTERNAL: 500,
};
