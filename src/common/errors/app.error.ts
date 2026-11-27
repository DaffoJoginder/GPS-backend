import { HttpException, HttpStatus } from '@nestjs/common';

/** Throw this (not raw HttpException) so the { code, message, details? } shape is guaranteed. */
export class AppError extends HttpException {
  constructor(code: string, message: string, status: HttpStatus, details?: unknown) {
    super({ code, message, ...(details === undefined ? {} : { details }) }, status);
  }

  static badRequest(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.BAD_REQUEST, details);
  }

  static unauthorized(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.UNAUTHORIZED, details);
  }

  static forbidden(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.FORBIDDEN, details);
  }

  static notFound(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.NOT_FOUND, details);
  }

  static conflict(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.CONFLICT, details);
  }

  static tooManyRequests(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.TOO_MANY_REQUESTS, details);
  }

  static locked(code: string, message: string, details?: unknown) {
    return new AppError(code, message, HttpStatus.LOCKED, details);
  }
}
