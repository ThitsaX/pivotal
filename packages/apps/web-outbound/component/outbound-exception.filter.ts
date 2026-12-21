// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { ArgumentsHost, BadRequestException, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import { Request, Response } from 'express';
import { ExtensionList, FspiopException, FspiopStatusTranslator, FspiopUserMessages, ErrorMessageLanguage } from '@shared/fspiop';
import { OutboundValidationErrorResponse, isOutboundValidationErrorResponse } from './outbound-validation-error';
import { stringifyForLog, toSendMoneyIdentifiers } from './request-log';
import { MdcContext } from '@shared/foundation';

interface LoggableErrorResponse {
    statusCode?: string;
}

const formatSendMoneyErrorResponseLog = (
    body: unknown,
    errorResponse: LoggableErrorResponse,
): string => {
    return `Post Send Money error response for ${toSendMoneyIdentifiers(body)}`
        + `: errorCode=${errorResponse?.statusCode ?? 'unknown'} ${stringifyForLog(errorResponse)}`;
};

const formatTransferStatusErrorResponseLog = (
    transferId: string | undefined,
    errorResponse: LoggableErrorResponse,
): string => {
    return `Get TransferStatus error response for TransferId ${transferId ?? 'unknown'}`
        + `: errorCode=${errorResponse?.statusCode ?? 'unknown'} ${stringifyForLog(errorResponse)}`;
};

export class OutboundErrorInformation {
    statusCode!: string;

    message!: string;

    localeMessage!: string;

    detailedDescription?: string;
}

@Catch()
export class OutboundExceptionFilter implements ExceptionFilter {

    private static readonly SEND_MONEY_PATH = '/secured/sendmoney';

    private static readonly TRANSFER_STATUS_PATH = /^\/secured\/transferStatus(?:\/([^/?]+))?\/?$/;

    private readonly logger = new Logger(OutboundExceptionFilter.name);
    constructor(
        private readonly language: ErrorMessageLanguage = FspiopUserMessages.DEFAULT_LANGUAGE,
    ) { }
    catch(exception: unknown, host: ArgumentsHost): void {
        const http = host.switchToHttp();
        const response = http.getResponse<Response>();
        const request = http.getRequest<Request>();

        const validationError = OutboundExceptionFilter.getValidationErrorResponse(exception);

        if (validationError != null) {
            this.logSendMoneyErrorResponse(request, validationError);
            this.logTransferStatusErrorResponse(request, validationError);

            response.status(400).json(validationError);
            return;
        }

        const fspiopException = OutboundExceptionFilter.toFspiopException(exception);
        const status = FspiopStatusTranslator.toHttpStatus(fspiopException);
        const errorInformation = this.toErrorInformation(fspiopException);

        // Diagnostics only: an unexpected failure is worth a stack trace, a deliberate
        // FspiopException is not. This condition must never gate the audit log below -
        // that is what previously dropped every non-ValidationPipe error response.
        if (fspiopException.originalError != null || !(exception instanceof FspiopException)) {
            this.logger.error(
                fspiopException.message,
                exception instanceof Error ? exception.stack : String(exception),
            );
        }

        this.logSendMoneyErrorResponse(request, errorInformation);
        this.logTransferStatusErrorResponse(request, errorInformation);

        response
            .status(status)
            .json(errorInformation);
    }

    /**
     * Writes the Post Send Money error-response line at ERROR level, on every error path.
     *
     * Deliberately code-agnostic. The set of reachable error codes is open-ended because
     * post-send-money.handler.ts#toFspiopException adopts whatever code the peer DFSP
     * returned, so filtering on any particular code here would silently drop the rest.
     */
    private logSendMoneyErrorResponse(
        request: Request | undefined,
        errorResponse: LoggableErrorResponse,
    ): void {
        if (!OutboundExceptionFilter.isPostSendMoney(request)) {
            return;
        }

        this.logger.error(formatSendMoneyErrorResponseLog(request?.body, errorResponse));
    }

    /**
     * Writes the Get TransferStatus error-response line at ERROR level for GET transferStatus
     * requests. Guard and pipe failures are thrown before the controller opens its MDC scope,
     * so the transfer ID is read from the path here and placed in MDC for this line.
     */
    private logTransferStatusErrorResponse(
        request: Request | undefined,
        errorResponse: LoggableErrorResponse,
    ): void {
        const match = OutboundExceptionFilter.matchTransferStatusPath(request);

        if (match == null) {
            return;
        }

        const {transferId} = match;

        MdcContext.run(
            {[MdcContext.TRANSFER_ID]: transferId},
            () => this.logger.error(formatTransferStatusErrorResponseLog(transferId, errorResponse)),
        );
    }

    private static matchTransferStatusPath(
        request: Request | undefined,
    ): {transferId: string | undefined} | undefined {
        if (request?.method !== 'GET') {
            return undefined;
        }

        const match = OutboundExceptionFilter.TRANSFER_STATUS_PATH.exec(request.path);

        return match == null ? undefined : {transferId: match[1]};
    }

    /**
     * The filter is global, so it also sees PUT sendmoney and the dfsp-list routes.
     * Without this check their failures would be logged as Send Money lines carrying
     * undefined identifiers, polluting the exact search this log exists to serve.
     */
    private static isPostSendMoney(request: Request | undefined): boolean {
        if (request?.method !== 'POST') {
            return false;
        }

        const path = request.route?.path ?? request.path;

        return path === OutboundExceptionFilter.SEND_MONEY_PATH;
    }

    private static toFspiopException(exception: unknown): FspiopException {
        return FspiopException.normalize(exception);
    }

    private toErrorInformation(exception: FspiopException): OutboundErrorInformation {
        const code = exception.errorDefinition.errorType.code;
        const defaultMessage = FspiopUserMessages.messageFor(
            code,
            FspiopUserMessages.DEFAULT_LANGUAGE,
        );
        const localeMessage = FspiopUserMessages.messageFor(code, this.language);

        const errorInformation = new OutboundErrorInformation();
        errorInformation.statusCode = code;
        errorInformation.message = defaultMessage;
        errorInformation.localeMessage = localeMessage;
        errorInformation.detailedDescription = OutboundExceptionFilter.toDetailedDescription(exception.extensionList) ?? exception.message;

        return errorInformation;
    }

    private static toDetailedDescription(extensionList: ExtensionList | undefined): string | undefined {
        const descriptions = (extensionList?.extension ?? [])
            .map((extension) => {
                const key = extension.key?.trim();
                const value = extension.value?.trim();

                if (key == null || key.length === 0) {
                    return value;
                }

                if (value == null || value.length === 0) {
                    return key;
                }

                return `${key}: ${value}`;
            })
            .filter((value): value is string => value != null && value.length > 0);

        return descriptions.length === 0
            ? undefined
            : descriptions.join(', ');
    }

    private static getValidationErrorResponse(
        exception: unknown,
    ): OutboundValidationErrorResponse | undefined {
        if (!(exception instanceof BadRequestException)) {
            return undefined;
        }

        const exceptionResponse = exception.getResponse();

        if (!isOutboundValidationErrorResponse(exceptionResponse)) {
            return undefined;
        }

        return exceptionResponse;
    }
}
