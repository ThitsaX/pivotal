// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject, Logger} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {TransactionMessage} from '@core/audit/common';
import {AuditTransactionPublisher} from '@core/audit/producer';
import {
    AmountType,
    FspiopAxios,
    FspiopAxiosError,
    FspiopErrors,
    FspiopErrorTranslator,
    FspiopException,
    FspiopHeaders,
    FspiopPubSubSubjects,
    FspiopResponseSubscriber,
    Money,
    Party,
    PartyIdInfo,
    QuotesPostRequest,
    TransactionInitiator,
    TransactionInitiatorType,
    TransactionScenario,
    TransactionType,
} from '@shared/fspiop';
import type {QuoteSuccessPayload} from '@shared/fspiop';
import {Ulid} from '@shared/ulid';
import {RequestToPayTransferCache} from '../cache';
import {
    RedisClient,
    RequestToPayAttemptRepository,
    RequestToPayRepository,
} from '../component';
import {RequestToPayTransferRequest} from '../dto';
import {
    RequestToPay,
    RequestToPayAttempt,
    RequestToPayAttemptState,
    RequestToPayRole,
    RequestToPayStatus,
} from '../model';
import {PostRequestToPayTransferCommand} from './post-request-to-pay-transfer.command';
import {RequestToPayTransferResponseMapper} from './request-to-pay-transfer-response.mapper';

@CommandHandler(PostRequestToPayTransferCommand)
export class PostRequestToPayTransferHandler
    implements ICommandHandler<PostRequestToPayTransferCommand, PostRequestToPayTransferCommand.Output> {

    private static readonly IN_FLIGHT_LOCK_TTL_MS = FspiopResponseSubscriber.DEFAULT_TIMEOUT_MS + 10_000;
    private static readonly REQUEST_TO_PAY_SUB_SCENARIO = 'REQUEST_TO_PAY';

    private readonly logger = new Logger(PostRequestToPayTransferHandler.name);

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
        @Inject(AuditTransactionPublisher)
        private readonly auditPublisher: AuditTransactionPublisher,
    ) {
    }

    async execute(
        command: PostRequestToPayTransferCommand,
    ): Promise<PostRequestToPayTransferCommand.Output> {
        const {source, request} = command.input;
        const lockToken = await this.redisClient.acquireLock(
            PostRequestToPayTransferHandler.lockKey(request.transactionRequestId),
            PostRequestToPayTransferHandler.IN_FLIGHT_LOCK_TTL_MS,
        );

        if (lockToken == null) {
            throw new FspiopException(
                FspiopErrors.GENERIC_CLIENT_ERROR,
                `Request ${request.transactionRequestId} is already being processed; ignoring duplicate request.`,
            );
        }

        try {
            return await this.executeLocked(source, request);
        } finally {
            await this.redisClient.releaseLock(
                PostRequestToPayTransferHandler.lockKey(request.transactionRequestId),
                lockToken,
            );
        }
    }

    private async executeLocked(
        source: string,
        request: RequestToPayTransferRequest,
    ): Promise<PostRequestToPayTransferCommand.Output> {
        const entity = await this.requestRepository.findByTransactionRequestId(
            source,
            request.transactionRequestId,
            RequestToPayRole.Payer,
        );

        if (entity == null) {
            throw new FspiopException(
                FspiopErrors.TRANSACTION_REQUEST_ID_NOT_FOUND,
                `transactionRequestId '${request.transactionRequestId}' was not found.`,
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
                `transactionRequestId '${request.transactionRequestId}' has expired.`,
            );
        }

        if (entity.status !== RequestToPayStatus.Open) {
            throw new FspiopException(
                FspiopErrors.GENERIC_CLIENT_ERROR,
                `transactionRequestId '${request.transactionRequestId}' is not open for payment.`,
            );
        }

        if (await this.attemptRepository.hasInProgressAttempt(entity.id)) {
            throw new FspiopException(
                FspiopErrors.GENERIC_CLIENT_ERROR,
                `A payment attempt is already in progress for '${request.transactionRequestId}'.`,
            );
        }

        const transferId = Ulid.generate();
        const quoteId = Ulid.generate();
        const now = new Date();
        const attempt = PostRequestToPayTransferHandler.toNewAttempt(
            entity.id,
            request.homeTransactionId,
            quoteId,
            transferId,
            now,
        );
        await this.attemptRepository.save(attempt);

        // transactionId = transferId so quote + transfer audit rows share one correlationId
        // (same pattern as send-money). transactionRequestId still carries the TR id.
        const quoteRequest = PostRequestToPayTransferHandler.toQuotesPostRequest(
            entity,
            quoteId,
            transferId,
        );
        const {quotesUrl} = this.fspiopAxios.settings;
        const headers = FspiopHeaders.Values.Quotes.forRequest(
            quoteId,
            source,
            entity.payeeFspId,
        );
        const successSubject = FspiopPubSubSubjects.Quotes.forSuccess(source, quoteId);
        const errorSubject = FspiopPubSubSubjects.Quotes.forError(source, quoteId);
        const waiter = this.subscriber.waitFor<QuoteSuccessPayload>(successSubject, errorSubject);

        await this.auditPublisher.publish(
            TransactionMessage.request(
                TransactionMessage.InvocationPhase.Quotes,
                TransactionMessage.InvocationGateway.Outbound,
                {
                    correlationId: transferId,
                    payerFsp: source,
                    payeeFsp: entity.payeeFspId,
                    request: quoteRequest,
                    occurredAt: now,
                },
            ),
        );

        try {
            await this.fspiopAxios.postQuotes(quotesUrl, headers, quoteRequest);
        } catch (error) {
            waiter.cancel();
            await this.markAttemptFailed(attempt, error);
            await this.publishQuotesError(transferId, source, entity.payeeFspId, quoteRequest, error);
            throw PostRequestToPayTransferHandler.toFspiopException(error);
        }

        try {
            const callbackPayload = await waiter.promise;
            const callback = callbackPayload.response;

            attempt.state = RequestToPayAttemptState.WaitingForQuoteAcceptance;
            attempt.quoteJson = callback as unknown as Record<string, unknown>;
            attempt.updatedAt = new Date();
            await this.attemptRepository.save(attempt);

            const cache = PostRequestToPayTransferHandler.toCache(
                entity,
                transferId,
                quoteId,
                request.homeTransactionId,
                callback,
                callbackPayload.iso20022QuoteResponse,
                now.toISOString(),
            );
            await this.redisClient.set(transferId, cache);

            await this.auditPublisher.publish(
                TransactionMessage.response(
                    TransactionMessage.InvocationPhase.Quotes,
                    TransactionMessage.InvocationGateway.Outbound,
                    {
                        correlationId: transferId,
                        payerFsp: source,
                        payeeFsp: entity.payeeFspId,
                        request: quoteRequest,
                        response: callback,
                        occurredAt: new Date(),
                    },
                ),
            );

            return new PostRequestToPayTransferCommand.Output(
                RequestToPayTransferResponseMapper.fromQuote(
                    entity,
                    transferId,
                    request.homeTransactionId,
                    callback,
                ),
            );
        } catch (error) {
            await this.markAttemptFailed(attempt, error);
            await this.publishQuotesError(transferId, source, entity.payeeFspId, quoteRequest, error);
            throw PostRequestToPayTransferHandler.toFspiopException(error);
        }
    }

    private async publishQuotesError(
        transferId: string,
        payerFsp: string,
        payeeFsp: string,
        quoteRequest: QuotesPostRequest,
        error: unknown,
    ): Promise<void> {
        const exception = PostRequestToPayTransferHandler.toFspiopException(error);
        try {
            await this.auditPublisher.publish(
                TransactionMessage.error(
                    TransactionMessage.InvocationPhase.Quotes,
                    TransactionMessage.InvocationGateway.Outbound,
                    {
                        correlationId: transferId,
                        payerFsp,
                        payeeFsp,
                        request: quoteRequest,
                        error: exception.toErrorObject(),
                        occurredAt: new Date(),
                    },
                ),
            );
        } catch (auditError) {
            this.logger.warn(
                `Failed to publish RTP quotes audit error for ${transferId}: ${
                    auditError instanceof Error ? auditError.message : String(auditError)
                }`,
            );
        }
    }

    private async markAttemptFailed(attempt: RequestToPayAttempt, error: unknown): Promise<void> {
        const exception = PostRequestToPayTransferHandler.toFspiopException(error);
        attempt.state = RequestToPayAttemptState.Aborted;
        attempt.errorCode = exception.errorDefinition.errorType.code;
        attempt.errorMessage = exception.message;
        attempt.updatedAt = new Date();
        await this.attemptRepository.save(attempt);
    }

    private static lockKey(transactionRequestId: string): string {
        return `rtp:${transactionRequestId}`;
    }

    private static toNewAttempt(
        requestToPayId: string,
        homeTransactionId: string,
        quoteId: string,
        transferId: string,
        now: Date,
    ): RequestToPayAttempt {
        const attempt = new RequestToPayAttempt();
        attempt.requestToPayId = requestToPayId;
        attempt.homeTransactionId = homeTransactionId;
        attempt.quoteId = quoteId;
        attempt.transferId = transferId;
        attempt.state = RequestToPayAttemptState.Quoting;
        attempt.transferState = null;
        attempt.errorCode = null;
        attempt.errorMessage = null;
        attempt.quoteJson = null;
        attempt.backendNotified = false;
        attempt.checkCount = 0;
        attempt.lastCheckedAt = null;
        attempt.createdAt = now;
        attempt.updatedAt = now;
        return attempt;
    }

    private static toQuotesPostRequest(
        entity: RequestToPay,
        quoteId: string,
        transferId: string,
    ): QuotesPostRequest {
        const amount = new Money();
        amount.amount = entity.amount;
        amount.currency = entity.currency;

        const transactionType = new TransactionType();
        transactionType.scenario = TransactionScenario.Payment;
        transactionType.subScenario = PostRequestToPayTransferHandler.REQUEST_TO_PAY_SUB_SCENARIO;
        transactionType.initiator = TransactionInitiator.Payee;
        transactionType.initiatorType = TransactionInitiatorType.Business;

        const body = new QuotesPostRequest();
        body.quoteId = quoteId;
        body.transactionId = transferId;
        body.transactionRequestId = entity.transactionRequestId;
        body.payee = PostRequestToPayTransferHandler.toPayeeParty(entity);
        body.payer = PostRequestToPayTransferHandler.toPayerParty(entity);
        body.amountType = AmountType.Receive;
        body.amount = amount;
        body.transactionType = transactionType;
        body.note = entity.note ?? undefined;
        body.expiration = entity.expiration.toISOString();
        return body;
    }

    private static toPayerParty(entity: RequestToPay): Party {
        const partyIdInfo = new PartyIdInfo();
        partyIdInfo.partyIdType = entity.payerIdType;
        partyIdInfo.partyIdentifier = entity.payerIdValue;
        partyIdInfo.partySubIdOrType = entity.payerIdSubValue ?? undefined;
        partyIdInfo.fspId = entity.payerFspId;

        const party = new Party();
        party.partyIdInfo = partyIdInfo;
        return party;
    }

    private static toPayeeParty(entity: RequestToPay): Party {
        const partyIdInfo = new PartyIdInfo();
        partyIdInfo.partyIdType = entity.payeeIdType;
        partyIdInfo.partyIdentifier = entity.payeeIdValue;
        partyIdInfo.fspId = entity.payeeFspId;

        const party = new Party();
        party.partyIdInfo = partyIdInfo;
        party.name = entity.payeeDisplayName ?? undefined;
        return party;
    }

    private static toCache(
        entity: RequestToPay,
        transferId: string,
        quoteId: string,
        homeTransactionId: string,
        quotes: QuoteSuccessPayload['response'],
        iso20022QuoteResponse: QuoteSuccessPayload['iso20022QuoteResponse'],
        initiatedTimestamp: string,
    ): RequestToPayTransferCache {
        const cache = new RequestToPayTransferCache();
        cache.transactionRequestId = entity.transactionRequestId;
        cache.transferId = transferId;
        cache.quoteId = quoteId;
        cache.homeTransactionId = homeTransactionId;
        cache.payerFsp = entity.payerFspId;
        cache.payeeFsp = entity.payeeFspId;
        cache.payer = PostRequestToPayTransferHandler.toPayerParty(entity);
        cache.payee = PostRequestToPayTransferHandler.toPayeeParty(entity);
        cache.amountType = AmountType.Receive;
        cache.amount = entity.amount;
        cache.currency = entity.currency;
        cache.note = entity.note ?? undefined;
        cache.quotes = quotes;
        cache.iso20022QuoteResponse = iso20022QuoteResponse;
        cache.initiatedTimestamp = initiatedTimestamp;
        return cache;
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
