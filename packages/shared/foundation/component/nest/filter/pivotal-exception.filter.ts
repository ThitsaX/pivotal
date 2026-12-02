// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger} from '@nestjs/common';
import {Response} from 'express';
import {PivotalException} from '../../../exception';
import {PivotalStatusTranslator} from '../../pivotal-status-translator';

interface PivotalErrorResponse {
    code: string;
    message: string;
    reason?: 'idle' | 'absolute';
}

@Catch()
export class PivotalExceptionFilter implements ExceptionFilter {

    private readonly logger = new Logger(PivotalExceptionFilter.name);

    catch(exception: unknown, host: ArgumentsHost, logDetails = true): void {
        const response = host.switchToHttp().getResponse<Response>();
        const {status, body} = PivotalExceptionFilter.translate(exception);

        if (!(exception instanceof HttpException) && !(exception instanceof PivotalException)) {
            if (logDetails) {
                this.logger.error(body.message, exception instanceof Error ? exception.stack : String(exception));
            } else {
                this.logger.error('An audited request failed with an unexpected error.');
            }
        }

        response.status(status).json(body);
    }

    static translate(exception: unknown): {status: number; body: PivotalErrorResponse} {
        // Guards and validation pipes already supply the intended HTTP status.
        if (exception instanceof HttpException) {
            const status = exception.getStatus();
            return {status, body: PivotalExceptionFilter.toErrorResponseFromHttpException(exception, status)};
        }
        const error = PivotalException.normalize(exception);
        return {status: PivotalStatusTranslator.toHttpStatus(error), body: PivotalExceptionFilter.toErrorResponse(error)};
    }

    private static toErrorResponse(exception: PivotalException): PivotalErrorResponse {
        return {
            code: exception.code,
            message: exception.message,
        };
    }

    private static toErrorResponseFromHttpException(exception: HttpException, status: number): PivotalErrorResponse {
        const body = exception.getResponse();
        const fallbackCode = PivotalExceptionFilter.codeForHttpStatus(status);

        if (body != null && typeof body === 'object') {
            const obj = body as {code?: unknown; message?: unknown; reason?: unknown};
            const code = typeof obj.code === 'string' && obj.code.trim().length > 0 ? obj.code : fallbackCode;
            const message = typeof obj.message === 'string' && obj.message.trim().length > 0
                ? obj.message
                : exception.message;
            const reason = code === 'AUTH_SESSION_EXPIRED' && (obj.reason === 'idle' || obj.reason === 'absolute')
                ? obj.reason : undefined;
            return {code, message, ...(reason != null ? {reason} : {})};
        }

        if (typeof body === 'string' && body.trim().length > 0) {
            return {code: fallbackCode, message: body};
        }

        return {code: fallbackCode, message: exception.message};
    }

    private static codeForHttpStatus(status: number): string {
        switch (status) {
            case HttpStatus.BAD_REQUEST:           return 'BAD_REQUEST';
            case HttpStatus.UNAUTHORIZED:          return 'UNAUTHORIZED';
            case HttpStatus.FORBIDDEN:             return 'FORBIDDEN';
            case HttpStatus.NOT_FOUND:             return 'NOT_FOUND';
            case HttpStatus.CONFLICT:              return 'CONFLICT';
            case HttpStatus.UNPROCESSABLE_ENTITY:  return 'UNPROCESSABLE_ENTITY';
            case HttpStatus.SERVICE_UNAVAILABLE:   return 'SERVICE_UNAVAILABLE';
            case HttpStatus.INTERNAL_SERVER_ERROR: return 'INTERNAL_SERVER_ERROR';
            default:                               return `HTTP_${status}`;
        }
    }
}
