// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {createHash} from 'node:crypto';
import {Inject, Logger} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {
    ExtensionList,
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
    TransactionInitiator,
    TransactionInitiatorType,
    TransactionRequestState,
    TransactionRequestsIDPutResponse,
    TransactionRequestsPostRequest,
    TransactionScenario,
    TransactionType,
} from '@shared/fspiop';
import {Ulid} from '@shared/ulid';
import {AmountDecimalValidator} from '../component';
import {RequestToPayRepository} from '../component/request-to-pay.repository';
import {RequestToPayRequest} from '../dto';
import {RequestToPay, RequestToPayRole, RequestToPayStatus} from '../model';
import {PostRequestToPayCommand} from './post-request-to-pay.command';
import {RequestToPayResponseMapper} from './request-to-pay-response.mapper';

@CommandHandler(PostRequestToPayCommand)
export class PostRequestToPayHandler
    implements ICommandHandler<PostRequestToPayCommand, PostRequestToPayCommand.Output> {

    private readonly logger = new Logger(PostRequestToPayHandler.name);

    constructor(
        @Inject(FspiopAxios)
        private readonly fspiopAxios: FspiopAxios,
        @Inject(FspiopResponseSubscriber)
        private readonly subscriber: FspiopResponseSubscriber,
        @Inject(RequestToPayRepository)
        private readonly repository: RequestToPayRepository,
        @Inject(AmountDecimalValidator)
        private readonly amountDecimalValidator: AmountDecimalValidator,
    ) {
    }

    async execute(command: PostRequestToPayCommand): Promise<PostRequestToPayCommand.Output> {
        const {source, request} = command.input;
        this.amountDecimalValidator.validate(request.amount);
        PostRequestToPayHandler.assertExpirationInFuture(request.expiration);

        const requestHash = PostRequestToPayHandler.hashRequest(request);
        const existing = await this.repository.findOpenByFspAndHomeId(source, request.homeR2PTxId);

        if (existing != null) {
            if (existing.requestHash != null && existing.requestHash !== requestHash) {
                throw new FspiopException(
                    FspiopErrors.MODIFIED_REQUEST,
                    `An open request already exists for homeR2PTxId '${request.homeR2PTxId}' with different details.`,
                );
            }

            return new PostRequestToPayCommand.Output(RequestToPayResponseMapper.fromEntity(existing));
        }

        const transactionRequestId = Ulid.generate();
        const now = new Date();
        const entity = PostRequestToPayHandler.toNewEntity(
            source,
            request,
            transactionRequestId,
            requestHash,
            now,
        );
        await this.repository.save(entity);

        const {transactionRequestsUrl, switchId} = this.fspiopAxios.settings;
        const payerFsp = request.payer.fspId!.trim();
        const headers = FspiopHeaders.Values.TransactionRequests.forRequest(
            transactionRequestId,
            source,
            payerFsp,
        );
        const body = PostRequestToPayHandler.toHubBody(source, request, transactionRequestId);

        const successSubject = FspiopPubSubSubjects.TransactionRequests.forSuccess(
            source,
            transactionRequestId,
        );
        const errorSubject = FspiopPubSubSubjects.TransactionRequests.forError(
            source,
            transactionRequestId,
        );
        // Hub may appear as FSPIOP-Source on error callbacks; inbound still keys by payee
        // (destination). Keep the switch subject as a defensive wait key.
        const hubErrorSubject = FspiopPubSubSubjects.TransactionRequests.forError(
            switchId,
            transactionRequestId,
        );

        const waiter = this.subscriber.waitFor<TransactionRequestsIDPutResponse>(
            successSubject,
            errorSubject,
            hubErrorSubject,
        );

        try {
            await this.fspiopAxios.postTransactionRequests(transactionRequestsUrl, headers, body);
        } catch (error) {
            waiter.cancel();
            await this.markFailed(entity, error);
            throw PostRequestToPayHandler.toFspiopException(error);
        }

        try {
            const callback = await waiter.promise;
            await this.applyCallback(entity, callback);
        } catch (error) {
            // Timeout / no callback → leave SENT so the portal can GET later.
            if (PostRequestToPayHandler.isTimeout(error)) {
                this.logger.warn(
                    `No transactionRequest callback yet for ${transactionRequestId}; returning SENT.`,
                );
                entity.updatedAt = new Date();
                await this.repository.save(entity);
            } else {
                await this.markFailed(entity, error);
                throw PostRequestToPayHandler.toFspiopException(error);
            }
        }

        const fresh = await this.repository.findByTransactionRequestId(source, transactionRequestId);
        return new PostRequestToPayCommand.Output(
            RequestToPayResponseMapper.fromEntity(fresh ?? entity),
        );
    }

    private async applyCallback(
        entity: RequestToPay,
        callback: TransactionRequestsIDPutResponse,
    ): Promise<void> {
        entity.transactionRequestState = callback.transactionRequestState;
        entity.updatedAt = new Date();

        if (callback.transactionRequestState === TransactionRequestState.Received
            || callback.transactionRequestState === TransactionRequestState.Pending) {
            entity.status = RequestToPayStatus.Open;
        } else if (callback.transactionRequestState === TransactionRequestState.Rejected) {
            entity.status = RequestToPayStatus.Rejected;
            entity.openHomeId = null;
            entity.reason = 'PAYER_REJECTED';
        } else if (callback.transactionRequestState === TransactionRequestState.Accepted) {
            // Unusual at create time; treat as open until a transfer completes.
            entity.status = RequestToPayStatus.Open;
        }

        await this.repository.save(entity);
    }

    private async markFailed(entity: RequestToPay, error: unknown): Promise<void> {
        const exception = PostRequestToPayHandler.toFspiopException(error);
        entity.status = RequestToPayStatus.Failed;
        entity.openHomeId = null;
        entity.errorCode = exception.errorDefinition.errorType.code;
        entity.errorMessage = exception.message;
        entity.updatedAt = new Date();
        await this.repository.save(entity);
    }

    private static assertExpirationInFuture(expiration: string): void {
        const expiresAt = new Date(expiration);
        if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
            throw new FspiopException(
                FspiopErrors.GENERIC_VALIDATION_ERROR,
                'expiration must be a future date-time.',
            );
        }
    }

    private static hashRequest(request: RequestToPayRequest): string {
        const canonical = JSON.stringify({
            homeR2PTxId: request.homeR2PTxId,
            payer: request.payer,
            payee: {
                idType: request.payee.idType,
                idValue: request.payee.idValue,
                idSubValue: request.payee.idSubValue,
                displayName: request.payee.displayName,
            },
            amount: request.amount,
            currency: request.currency,
            expiration: request.expiration,
            note: request.note,
            extensionList: request.extensionList,
        });
        return createHash('sha256').update(canonical).digest('hex');
    }

    private static toNewEntity(
        source: string,
        request: RequestToPayRequest,
        transactionRequestId: string,
        requestHash: string,
        now: Date,
    ): RequestToPay {
        const entity = new RequestToPay();
        entity.role = RequestToPayRole.Payee;
        entity.fspId = source;
        entity.homeId = request.homeR2PTxId;
        entity.transactionRequestId = transactionRequestId;
        entity.payerFspId = request.payer.fspId!.trim();
        entity.payerIdType = request.payer.idType;
        entity.payerIdValue = request.payer.idValue;
        entity.payerIdSubValue = request.payer.idSubValue?.trim() || null;
        entity.payeeFspId = source;
        entity.payeeIdType = request.payee.idType;
        entity.payeeIdValue = request.payee.idValue;
        entity.payeeDisplayName = request.payee.displayName?.trim() || null;
        entity.amount = request.amount;
        entity.currency = request.currency;
        entity.note = request.note?.trim() || null;
        entity.expiration = new Date(request.expiration);
        entity.transactionRequestState = null;
        entity.status = RequestToPayStatus.Sent;
        entity.reason = null;
        entity.errorCode = null;
        entity.errorMessage = null;
        entity.requestHash = requestHash;
        entity.openHomeId = request.homeR2PTxId;
        entity.completedTransferId = null;
        entity.completedAt = null;
        entity.createdAt = now;
        entity.updatedAt = now;
        return entity;
    }

    private static toHubBody(
        source: string,
        request: RequestToPayRequest,
        transactionRequestId: string,
    ): TransactionRequestsPostRequest {
        const amount = new Money();
        amount.amount = request.amount;
        amount.currency = request.currency;

        const payer = new PartyIdInfo();
        payer.partyIdType = request.payer.idType;
        payer.partyIdentifier = request.payer.idValue;
        payer.partySubIdOrType = request.payer.idSubValue;
        payer.fspId = request.payer.fspId!.trim();

        const payeeIdInfo = new PartyIdInfo();
        payeeIdInfo.partyIdType = request.payee.idType;
        payeeIdInfo.partyIdentifier = request.payee.idValue;
        payeeIdInfo.fspId = source;

        const payee = new Party();
        payee.partyIdInfo = payeeIdInfo;
        payee.name = request.payee.displayName;

        const transactionType = new TransactionType();
        transactionType.scenario = TransactionScenario.Payment;
        transactionType.initiator = TransactionInitiator.Payee;
        transactionType.initiatorType = TransactionInitiatorType.Business;

        const body = new TransactionRequestsPostRequest();
        body.transactionRequestId = transactionRequestId;
        body.payee = payee;
        body.payer = payer;
        body.amount = amount;
        body.transactionType = transactionType;
        body.note = request.note;
        body.expiration = request.expiration;

        if (request.extensionList != null && request.extensionList.length > 0) {
            const extensionList = new ExtensionList();
            extensionList.extension = request.extensionList;
            body.extensionList = extensionList;
        }

        return body;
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
