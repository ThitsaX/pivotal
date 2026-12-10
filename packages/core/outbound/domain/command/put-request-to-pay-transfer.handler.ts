// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject, Logger} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {TransactionMessage} from '@core/audit/common';
import {AuditTransactionPublisher} from '@core/audit/producer';
import {
    FspiopAxios,
    FspiopAxiosError,
    FspiopErrors,
    FspiopErrorTranslator,
    FspiopException,
    FspiopHeaders,
    FspiopPubSubSubjects,
    FspiopResponseSubscriber,
    QuotesIDPutResponse,
    TransactionRequestState,
    TransactionRequestsIDPutResponse,
    TransfersIDPutResponse,
    TransfersPostRequest,
    TransferState,
} from '@shared/fspiop';
import type {Iso20022PostTransfersContext, OriginalIso20022QuoteResponsePayload} from '@shared/iso20022';
import {RequestToPayTransferCache} from '../cache';
import {
    AmountDecimalValidator,
    RedisClient,
    RequestToPayAttemptRepository,
    RequestToPayRepository,
} from '../component';
import {
    RequestToPay,
    RequestToPayAttempt,
    RequestToPayAttemptState,
    RequestToPayRole,
    RequestToPayStatus,
} from '../model';
import {PutRequestToPayTransferCommand} from './put-request-to-pay-transfer.command';
import {RequestToPayTransferResponseMapper} from './request-to-pay-transfer-response.mapper';

@CommandHandler(PutRequestToPayTransferCommand)
export class PutRequestToPayTransferHandler
    implements ICommandHandler<PutRequestToPayTransferCommand, PutRequestToPayTransferCommand.Output> {

    private static readonly IN_FLIGHT_LOCK_TTL_MS = FspiopResponseSubscriber.DEFAULT_TIMEOUT_MS + 10_000;
    private static readonly HOME_TRANSACTION_ID_EXTENSION_KEY = 'homeTransactionId';

    private readonly logger = new Logger(PutRequestToPayTransferHandler.name);

    constructor(
        @Inject(FspiopAxios)
        private readonly fspiopAxios: FspiopAxios,
        @Inject(FspiopResponseSubscriber)
        private readonly subscriber: FspiopResponseSubscriber,
        @Inject(RedisClient)
        private readonly redisClient: RedisClient,
        @Inject(RequestToPayRepository)
        private readonly requestRepository: RequestToPayRepository,
        @Inject(RequestToPayAttemptRepository)
        private readonly attemptRepository: RequestToPayAttemptRepository,
        @Inject(AmountDecimalValidator)
        private readonly amountDecimalValidator: AmountDecimalValidator,
        @Inject(AuditTransactionPublisher)
        private readonly auditPublisher: AuditTransactionPublisher,
    ) {
    }

    async execute(
        command: PutRequestToPayTransferCommand,
    ): Promise<PutRequestToPayTransferCommand.Output> {
        const {transactionRequestId} = command.input;
        const lockToken = await this.redisClient.acquireLock(
            PutRequestToPayTransferHandler.lockKey(transactionRequestId),
            PutRequestToPayTransferHandler.IN_FLIGHT_LOCK_TTL_MS,
        );

        if (lockToken == null) {
            throw new FspiopException(
                FspiopErrors.GENERIC_CLIENT_ERROR,
                `Request ${transactionRequestId} is already being processed; ignoring duplicate request.`,
            );
        }

        try {
            return await this.executeLocked(command);
        } finally {
            await this.redisClient.releaseLock(
                PutRequestToPayTransferHandler.lockKey(transactionRequestId),
                lockToken,
            );
        }
    }

    private async executeLocked(
        command: PutRequestToPayTransferCommand,
    ): Promise<PutRequestToPayTransferCommand.Output> {
        const {source, transactionRequestId, acceptQuote} = command.input;

        const entity = await this.requestRepository.findByTransactionRequestId(
            source,
            transactionRequestId,
            RequestToPayRole.Payer,
        );

        if (entity == null) {
            throw new FspiopException(
                FspiopErrors.TRANSACTION_REQUEST_ID_NOT_FOUND,
                `transactionRequestId '${transactionRequestId}' was not found.`,
            );
        }

        if (entity.expiration.getTime() <= Date.now()) {
            if (entity.status === RequestToPayStatus.Open) {
                entity.status = RequestToPayStatus.Expired;
                entity.openHomeId = null;
                entity.updatedAt = new Date();
                await this.requestRepository.save(entity);
            }
            throw new FspiopException(
                FspiopErrors.TRANSACTION_REQUEST_EXPIRED,
                `transactionRequestId '${transactionRequestId}' has expired.`,
            );
        }

        if (entity.status !== RequestToPayStatus.Open) {
            throw new FspiopException(
                FspiopErrors.GENERIC_CLIENT_ERROR,
                `transactionRequestId '${transactionRequestId}' is not open for payment.`,
            );
        }

        const attempt = await this.attemptRepository.findLatestByRequestToPayId(entity.id);
        if (attempt == null || attempt.state !== RequestToPayAttemptState.WaitingForQuoteAcceptance) {
            throw new FspiopException(
                FspiopErrors.QUOTE_ID_NOT_FOUND,
                `No quote yet for '${transactionRequestId}'. Call POST /secured/requesttopaytransfer first.`,
            );
        }

        const transferId = attempt.transferId;
        if (transferId == null) {
            throw new FspiopException(
                FspiopErrors.QUOTE_ID_NOT_FOUND,
                `No transferId on quote attempt for '${transactionRequestId}'.`,
            );
        }

        const cache = await this.redisClient.get<RequestToPayTransferCache>(transferId);
        if (cache == null || cache.quotes == null) {
            throw new FspiopException(
                FspiopErrors.QUOTE_ID_NOT_FOUND,
                `Quote session was not found for transfer '${transferId}'.`,
            );
        }

        const quoteExpiration = new Date(cache.quotes.expiration);
        if (Number.isNaN(quoteExpiration.getTime()) || quoteExpiration.getTime() <= Date.now()) {
            attempt.state = RequestToPayAttemptState.Aborted;
            attempt.errorCode = FspiopErrors.QUOTE_EXPIRED.errorType.code;
            attempt.errorMessage = 'Quote expired.';
            attempt.updatedAt = new Date();
            await this.attemptRepository.save(attempt);
            await this.redisClient.delete(transferId);
            throw new FspiopException(
                FspiopErrors.QUOTE_EXPIRED,
                'The quote has expired. Get a new quote.',
            );
        }

        if (!acceptQuote) {
            return this.decline(entity, attempt, cache);
        }

        return this.accept(entity, attempt, cache);
    }

    private async decline(
        entity: RequestToPay,
        attempt: RequestToPayAttempt,
        cache: RequestToPayTransferCache,
    ): Promise<PutRequestToPayTransferCommand.Output> {
        // Mirror send-money quote rejection: Transfers request + error on the same
        // correlationId as the earlier Quotes audit row (transferId).
        const transfersPostRequest = PutRequestToPayTransferHandler.toTransfersPostRequest(cache);
        const rejection = new FspiopException(
            FspiopErrors.GENERIC_PAYER_REJECTION,
            'Payer declined request-to-pay quote.',
        );
        await this.publishTransfersRequest(cache, transfersPostRequest);
        await this.publishTransfersError(cache, transfersPostRequest, rejection);

        const {transactionRequestsUrl} = this.fspiopAxios.settings;
        const headers = FspiopHeaders.Values.TransactionRequests.forResult(
            entity.transactionRequestId,
            entity.payeeFspId,
            entity.payerFspId,
        );
        const body = new TransactionRequestsIDPutResponse();
        body.transactionRequestState = TransactionRequestState.Rejected;

        try {
            await this.fspiopAxios.putTransactionRequests(
                transactionRequestsUrl,
                headers,
                entity.transactionRequestId,
                body,
            );
        } catch (error) {
            throw PutRequestToPayTransferHandler.toFspiopException(error);
        }

        attempt.state = RequestToPayAttemptState.Rejected;
        attempt.updatedAt = new Date();
        await this.attemptRepository.save(attempt);

        entity.status = RequestToPayStatus.Rejected;
        entity.transactionRequestState = TransactionRequestState.Rejected;
        entity.reason = 'PAYER_DECLINED';
        entity.openHomeId = null;
        entity.updatedAt = new Date();
        await this.requestRepository.save(entity);

        await this.redisClient.delete(cache.transferId);

        return new PutRequestToPayTransferCommand.Output(
            RequestToPayTransferResponseMapper.fromCache(
                cache,
                entity,
                RequestToPayAttemptState.Rejected,
            ),
        );
    }

    private async accept(
        entity: RequestToPay,
        attempt: RequestToPayAttempt,
        cache: RequestToPayTransferCache,
    ): Promise<PutRequestToPayTransferCommand.Output> {
        const transferId = cache.transferId;
        const transfersPostRequest = PutRequestToPayTransferHandler.toTransfersPostRequest(cache);
        this.amountDecimalValidator.validate(transfersPostRequest.amount);

        const {transfersUrl} = this.fspiopAxios.settings;
        const headers = FspiopHeaders.Values.Transfers.forRequest(
            transferId,
            cache.payerFsp,
            cache.payeeFsp,
        );
        const successSubject = FspiopPubSubSubjects.Transfers.forSuccess(cache.payerFsp, transferId);
        const errorSubject = FspiopPubSubSubjects.Transfers.forError(cache.payerFsp, transferId);
        const waiter = this.subscriber.waitFor<TransfersIDPutResponse>(successSubject, errorSubject);

        attempt.state = RequestToPayAttemptState.Pending;
        attempt.updatedAt = new Date();
        await this.attemptRepository.save(attempt);

        await this.publishTransfersRequest(cache, transfersPostRequest);

        try {
            await this.fspiopAxios.postTransfers(
                transfersUrl,
                headers,
                transfersPostRequest,
                PutRequestToPayTransferHandler.toIso20022Context(cache.iso20022QuoteResponse),
            );
        } catch (error) {
            waiter.cancel();
            await this.markAttemptAborted(attempt, error);
            await this.publishTransfersError(cache, transfersPostRequest, error);
            await this.redisClient.delete(transferId);
            throw PutRequestToPayTransferHandler.toFspiopException(error);
        }

        try {
            const callback = await waiter.promise;
            return await this.applyTransferCallback(
                entity,
                attempt,
                cache,
                transfersPostRequest,
                callback,
            );
        } catch (error) {
            if (PutRequestToPayTransferHandler.isTimeout(error)) {
                this.logger.warn(
                    `No transfer callback yet for ${transferId}; returning PENDING.`,
                );
                attempt.state = RequestToPayAttemptState.Pending;
                attempt.updatedAt = new Date();
                await this.attemptRepository.save(attempt);
                return new PutRequestToPayTransferCommand.Output(
                    RequestToPayTransferResponseMapper.fromCache(
                        cache,
                        entity,
                        RequestToPayAttemptState.Pending,
                    ),
                );
            }

            await this.markAttemptAborted(attempt, error);
            await this.publishTransfersError(cache, transfersPostRequest, error);
            await this.redisClient.delete(transferId);
            throw PutRequestToPayTransferHandler.toFspiopException(error);
        }
    }

    private async applyTransferCallback(
        entity: RequestToPay,
        attempt: RequestToPayAttempt,
        cache: RequestToPayTransferCache,
        transfersPostRequest: TransfersPostRequest,
        callback: TransfersIDPutResponse,
    ): Promise<PutRequestToPayTransferCommand.Output> {
        attempt.transferState = callback.transferState;
        attempt.updatedAt = new Date();

        // Align with send-money: sample payee connectors commonly PUT RESERVED as the
        // terminal callback in local stacks. Only ABORTED is treated as failure here.
        if (callback.transferState === TransferState.Aborted) {
            attempt.state = RequestToPayAttemptState.Aborted;
            attempt.errorCode = FspiopErrors.GENERIC_PAYEE_REJECTION.errorType.code;
            attempt.errorMessage = `Transfer ended in state ${callback.transferState}.`;
            await this.attemptRepository.save(attempt);
            await this.publishTransfersError(
                cache,
                transfersPostRequest,
                new FspiopException(
                    FspiopErrors.GENERIC_PAYEE_REJECTION,
                    `Transfer ended in state ${callback.transferState}.`,
                ),
            );
            await this.redisClient.delete(cache.transferId);

            return new PutRequestToPayTransferCommand.Output(
                RequestToPayTransferResponseMapper.fromCache(
                    cache,
                    entity,
                    RequestToPayAttemptState.Aborted,
                ),
            );
        }

        attempt.state = RequestToPayAttemptState.Completed;
        await this.attemptRepository.save(attempt);

        const completedAt = callback.completedTimestamp != null
            ? new Date(callback.completedTimestamp)
            : new Date();
        entity.status = RequestToPayStatus.Completed;
        entity.completedTransferId = cache.transferId;
        entity.completedAt = completedAt;
        entity.transactionRequestState = TransactionRequestState.Accepted;
        entity.openHomeId = null;
        entity.updatedAt = new Date();
        await this.requestRepository.save(entity);
        await this.redisClient.delete(cache.transferId);

        await this.auditPublisher.publish(
            TransactionMessage.response(
                TransactionMessage.InvocationPhase.Transfers,
                TransactionMessage.InvocationGateway.Outbound,
                {
                    correlationId: cache.transferId,
                    payerFsp: cache.payerFsp,
                    payeeFsp: cache.payeeFsp,
                    request: transfersPostRequest,
                    response: callback,
                    occurredAt: completedAt,
                },
            ),
        );

        // Notify payee FSP so their RequestToPay row can move OPEN → COMPLETED.
        await this.notifyPayeeAccepted(entity, cache.transferId);

        return new PutRequestToPayTransferCommand.Output(
            RequestToPayTransferResponseMapper.fromCache(
                cache,
                entity,
                RequestToPayAttemptState.Completed,
                completedAt.toISOString(),
            ),
        );
    }

    private async publishTransfersRequest(
        cache: RequestToPayTransferCache,
        transfersPostRequest: TransfersPostRequest,
    ): Promise<void> {
        await this.auditPublisher.publish(
            TransactionMessage.request(
                TransactionMessage.InvocationPhase.Transfers,
                TransactionMessage.InvocationGateway.Outbound,
                {
                    correlationId: cache.transferId,
                    payerFsp: cache.payerFsp,
                    payeeFsp: cache.payeeFsp,
                    request: transfersPostRequest,
                    occurredAt: new Date(),
                },
            ),
        );
    }

    private async publishTransfersError(
        cache: RequestToPayTransferCache,
        transfersPostRequest: TransfersPostRequest,
        error: unknown,
    ): Promise<void> {
        const exception = PutRequestToPayTransferHandler.toFspiopException(error);
        try {
            await this.auditPublisher.publish(
                TransactionMessage.error(
                    TransactionMessage.InvocationPhase.Transfers,
                    TransactionMessage.InvocationGateway.Outbound,
                    {
                        correlationId: cache.transferId,
                        payerFsp: cache.payerFsp,
                        payeeFsp: cache.payeeFsp,
                        request: transfersPostRequest,
                        error: exception.toErrorObject(),
                        occurredAt: new Date(),
                    },
                ),
            );
        } catch (auditError) {
            this.logger.warn(
                `Failed to publish RTP transfers audit error for ${cache.transferId}: ${
                    auditError instanceof Error ? auditError.message : String(auditError)
                }`,
            );
        }
    }

    /**
     * Best-effort PUT /transactionRequests/{ID} ACCEPTED after transfer success.
     * Money already moved — failures are logged, not thrown.
     */
    private async notifyPayeeAccepted(entity: RequestToPay, transferId: string): Promise<void> {
        const {transactionRequestsUrl} = this.fspiopAxios.settings;
        const headers = FspiopHeaders.Values.TransactionRequests.forResult(
            entity.transactionRequestId,
            entity.payeeFspId,
            entity.payerFspId,
        );
        const body = new TransactionRequestsIDPutResponse();
        body.transactionRequestState = TransactionRequestState.Accepted;
        body.transactionId = transferId;

        try {
            await this.fspiopAxios.putTransactionRequests(
                transactionRequestsUrl,
                headers,
                entity.transactionRequestId,
                body,
            );
        } catch (error) {
            this.logger.warn(
                `Transfer ${transferId} completed but failed to notify payee ACCEPTED for ${entity.transactionRequestId}: ${
                    error instanceof Error ? error.message : String(error)
                }`,
            );
        }
    }

    private async markAttemptAborted(attempt: RequestToPayAttempt, error: unknown): Promise<void> {
        const exception = PutRequestToPayTransferHandler.toFspiopException(error);
        attempt.state = RequestToPayAttemptState.Aborted;
        attempt.errorCode = exception.errorDefinition.errorType.code;
        attempt.errorMessage = exception.message;
        attempt.updatedAt = new Date();
        await this.attemptRepository.save(attempt);
    }

    private static lockKey(transactionRequestId: string): string {
        return `rtp:${transactionRequestId}`;
    }

    private static toTransfersPostRequest(cache: RequestToPayTransferCache): TransfersPostRequest {
        const quotes = cache.quotes as QuotesIDPutResponse;
        const body = new TransfersPostRequest();
        body.transferId = cache.transferId;
        body.payerFsp = cache.payerFsp;
        body.payeeFsp = cache.payeeFsp;
        body.amount = quotes.transferAmount;
        body.ilpPacket = quotes.ilpPacket;
        body.condition = quotes.condition;
        body.expiration = quotes.expiration;
        body.extensionList = PutRequestToPayTransferHandler.toExtensionList(
            quotes,
            cache.homeTransactionId,
        );
        return body;
    }

    private static toExtensionList(
        quotes: QuotesIDPutResponse,
        homeTransactionId: string,
    ): QuotesIDPutResponse['extensionList'] {
        const extension = [...(quotes.extensionList?.extension ?? [])]
            .filter((item) => item.key?.trim().toLowerCase()
                !== PutRequestToPayTransferHandler.HOME_TRANSACTION_ID_EXTENSION_KEY.toLowerCase())
            .map((item) => ({...item}));

        if (homeTransactionId.length > 0) {
            extension.push({
                key: PutRequestToPayTransferHandler.HOME_TRANSACTION_ID_EXTENSION_KEY,
                value: homeTransactionId,
            });
        }

        return extension.length > 0 ? {extension} : undefined;
    }

    private static toIso20022Context(
        iso20022QuoteResponse: OriginalIso20022QuoteResponsePayload | undefined,
    ): Iso20022PostTransfersContext | undefined {
        return iso20022QuoteResponse != null
            ? {isoPostQuoteResponse: iso20022QuoteResponse}
            : undefined;
    }

    private static isTimeout(error: unknown): boolean {
        return error instanceof FspiopException
            && error.errorDefinition.errorType.code
                === FspiopErrors.SERVER_TIMED_OUT.errorType.code;
    }

    private static toFspiopException(error: unknown): FspiopException {
        if (error instanceof FspiopException) {
            return error;
        }

        if (FspiopAxiosError.is(error)) {
            const info = error.errorInformationResponse?.errorInformation;
            const code = info?.errorCode ?? '';
            const desc = info?.errorDescription?.trim().length
                ? info.errorDescription
                : 'Communication error';
            const errorDef = FspiopErrors.find(code) ?? FspiopErrors.COMMUNICATION_ERROR;
            return new FspiopException(errorDef, desc, info?.extensionList);
        }

        return FspiopErrorTranslator.toFspiopException(error);
    }
}
