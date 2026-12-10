// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Body, Controller, Headers, HttpCode, HttpStatus, Inject, Logger, Param, Post, Put} from '@nestjs/common';
import {CommandBus, ICommand} from '@nestjs/cqrs';
import {
    HandlePostTransactionRequestsCommand,
    HandlePutTransactionRequestsCommand,
    HandlePutTransactionRequestsErrorCommand,
} from '@core/inbound/domain';
import {
    ErrorInformationObject,
    ErrorInformationResponse,
    FspiopErrors,
    FspiopHeaders,
    TransactionRequestsIDPutResponse,
    TransactionRequestsPostRequest,
} from '@shared/fspiop';
import {MdcContext} from '@shared/foundation';
import {InboundRequestLogger} from './inbound-request-logger';

@Controller('transactionRequests')
export class TransactionRequestsController {

    private static readonly FALLBACK_ERROR = FspiopErrors.INTERNAL_SERVER_ERROR.toErrorObject();
    private readonly logger = new Logger(TransactionRequestsController.name);

    constructor(
        @Inject(CommandBus)
        private readonly commandBus: CommandBus,
    ) {
    }

    private static headerValue(value: string | string[] | undefined, fallback = ''): string {
        if (value == null) {
            return fallback;
        }

        if (Array.isArray(value)) {
            return value[0] ?? fallback;
        }

        return value;
    }

    private static optionalHeaderValue(value: string | string[] | undefined): string | null {
        const header = TransactionRequestsController.headerValue(value).trim();
        return header.length > 0 ? header : null;
    }

    private static toErrorInformationObject(response: ErrorInformationResponse | undefined): ErrorInformationObject {
        return {
            errorInformation:
                response?.errorInformation
                ?? TransactionRequestsController.FALLBACK_ERROR.errorInformation,
        };
    }

    /**
     * Hub → Payer Pivotal. Source = payee, Destination = payer.
     */
    @Post()
    @HttpCode(HttpStatus.ACCEPTED)
    async postTransactionRequests(
        @Headers(FspiopHeaders.Names.TRACE_PARENT) traceparentHeader: string | string[] | undefined,
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) sourceHeader: string | string[] | undefined,
        @Headers(FspiopHeaders.Names.FSPIOP_DESTINATION) destinationHeader: string | string[] | undefined,
        @Body() request: TransactionRequestsPostRequest,
    ): Promise<void> {

        InboundRequestLogger.logBodyBeforeRepresentationConversion(
            this.logger,
            'POST /transactionRequests',
            request,
        );

        MdcContext.run({[MdcContext.TRANSFER_ID]: request.transactionRequestId}, () => {
            this.dispatch(() => {
                this.logger.log(
                    `Post TransactionRequest ${request.transactionRequestId} : ${JSON.stringify(request)}`,
                );
                const correlationId = TransactionRequestsController.optionalHeaderValue(traceparentHeader);
                const payeeFsp = TransactionRequestsController.headerValue(sourceHeader);
                const payerFsp = TransactionRequestsController.headerValue(destinationHeader);

                return new HandlePostTransactionRequestsCommand(
                    new HandlePostTransactionRequestsCommand.Input(
                        correlationId,
                        payerFsp,
                        payeeFsp,
                        request,
                    ),
                );
            });
        });
    }

    @Put(':transactionRequestId/error')
    @HttpCode(HttpStatus.OK)
    async putTransactionRequestsError(
        @Param('transactionRequestId') transactionRequestId: string,
        @Headers(FspiopHeaders.Names.TRACE_PARENT) traceparentHeader: string | string[] | undefined,
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) sourceHeader: string | string[] | undefined,
        @Headers(FspiopHeaders.Names.FSPIOP_DESTINATION) destinationHeader: string | string[] | undefined,
        @Body() request: ErrorInformationResponse | undefined,
    ): Promise<void> {

        InboundRequestLogger.logBodyBeforeRepresentationConversion(
            this.logger,
            'PUT /transactionRequests/error',
            request,
        );

        MdcContext.run({[MdcContext.TRANSFER_ID]: transactionRequestId}, () => {
            this.dispatch(() => {
                this.logger.log(
                    `Put TransactionRequest Error ${transactionRequestId} : ${JSON.stringify(request)}`,
                );
                const correlationId = TransactionRequestsController.optionalHeaderValue(traceparentHeader);
                // Callback destination is the payee (initiator / waiter).
                const payeeFsp = TransactionRequestsController.headerValue(destinationHeader);
                const payerFsp = TransactionRequestsController.headerValue(sourceHeader);
                const error = TransactionRequestsController.toErrorInformationObject(request);

                return new HandlePutTransactionRequestsErrorCommand(
                    new HandlePutTransactionRequestsErrorCommand.Input(
                        correlationId,
                        payerFsp,
                        payeeFsp,
                        transactionRequestId,
                        error,
                    ),
                );
            });
        });
    }

    /**
     * Hub → Payee Pivotal callback. Destination = payee (who is waiting on outbound).
     */
    @Put(':transactionRequestId')
    @HttpCode(HttpStatus.OK)
    async putTransactionRequests(
        @Param('transactionRequestId') transactionRequestId: string,
        @Headers(FspiopHeaders.Names.TRACE_PARENT) traceparentHeader: string | string[] | undefined,
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) sourceHeader: string | string[] | undefined,
        @Headers(FspiopHeaders.Names.FSPIOP_DESTINATION) destinationHeader: string | string[] | undefined,
        @Body() request: TransactionRequestsIDPutResponse,
    ): Promise<void> {

        InboundRequestLogger.logBodyBeforeRepresentationConversion(
            this.logger,
            'PUT /transactionRequests',
            request,
        );

        MdcContext.run({[MdcContext.TRANSFER_ID]: transactionRequestId}, () => {
            this.dispatch(() => {
                this.logger.log(
                    `Put TransactionRequest ${transactionRequestId} : ${JSON.stringify(request)}`,
                );
                const correlationId = TransactionRequestsController.optionalHeaderValue(traceparentHeader);
                const payeeFsp = TransactionRequestsController.headerValue(destinationHeader);
                const payerFsp = TransactionRequestsController.headerValue(sourceHeader);

                return new HandlePutTransactionRequestsCommand(
                    new HandlePutTransactionRequestsCommand.Input(
                        correlationId,
                        payerFsp,
                        payeeFsp,
                        transactionRequestId,
                        request,
                    ),
                );
            });
        });
    }

    private dispatch(commandFactory: () => ICommand): void {
        setImmediate(() => {
            void this.commandBus.execute(commandFactory())
                .catch((error: unknown) => {
                    const message = error instanceof Error ? error.message : String(error);
                    const stack = error instanceof Error ? error.stack : undefined;
                    this.logger.error(message, stack);
                });
        });
    }
}
