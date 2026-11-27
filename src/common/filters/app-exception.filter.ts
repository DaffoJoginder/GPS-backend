import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

/** Every error leaves the API as { code, message, details? }. */
export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

@Catch()
export class AppExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(AppExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const body = this.toBody(exception, status);

    if (status >= 500) {
      this.logger.error(`${req.method} ${req.url} → ${body.code}`, (exception as Error)?.stack);
    }

    res.status(status).json(body);
  }

  private toBody(exception: unknown, status: number): ApiErrorBody {
    if (exception instanceof HttpException) {
      const payload = exception.getResponse();

      if (typeof payload === 'object' && payload !== null && 'code' in payload) {
        return payload as ApiErrorBody;
      }

      // class-validator failures arrive as { message: string[] }
      const message =
        typeof payload === 'string'
          ? payload
          : ((payload as Record<string, unknown>).message as string | string[]);

      return {
        code: defaultCodeFor(status),
        message: Array.isArray(message) ? 'Validation failed' : message,
        ...(Array.isArray(message) ? { details: message } : {}),
      };
    }

    return { code: 'INTERNAL_ERROR', message: 'Something went wrong' };
  }
}

function defaultCodeFor(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return 'BAD_REQUEST';
    case HttpStatus.UNAUTHORIZED:
      return 'UNAUTHENTICATED';
    case HttpStatus.FORBIDDEN:
      return 'FORBIDDEN';
    case HttpStatus.NOT_FOUND:
      return 'NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'RATE_LIMITED';
    case HttpStatus.LOCKED:
      return 'ACCOUNT_LOCKED';
    case HttpStatus.NOT_IMPLEMENTED:
      return 'NOT_IMPLEMENTED';
    default:
      return 'INTERNAL_ERROR';
  }
}
