import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {TransactionMessage} from '../../../../../packages/core/audit/common';
import {RequestToPayTransferCache} from '../../../../../packages/core/outbound/domain/cache';
import {PutRequestToPayTransferCommand} from '../../../../../packages/core/outbound/domain/command/put-request-to-pay-transfer.command';
import {PutRequestToPayTransferHandler} from '../../../../../packages/core/outbound/domain/command/put-request-to-pay-transfer.handler';
import {
    RequestToPay,
    RequestToPayAttempt,
    RequestToPayAttemptState,
    RequestToPayRole,
    RequestToPayStatus,
} from '../../../../../packages/core/outbound/domain/model';
import {
    AmountType,
    Currency,
    Money,
    Party,
    PartyIdInfo,
    PartyIdType,
    QuotesIDPutResponse,
    TransactionRequestState,
    TransactionRequestsIDPutResponse,
    TransfersIDPutResponse,
    TransfersPostRequest,
    TransferState,
} from '../../../../../packages/shared/fspiop';

function party(fspId: string, id: string): Party {
    const partyIdInfo = new PartyIdInfo();
    partyIdInfo.fspId = fspId;
    partyIdInfo.partyIdType = PartyIdType.Msisdn;
    partyIdInfo.partyIdentifier = id;
    const value = new Party();
    value.partyIdInfo = partyIdInfo;
    return value;
}

function openPayerEntity(): RequestToPay {
    const entity = new RequestToPay();
    entity.id = '10';
    entity.role = RequestToPayRole.Payer;
    entity.fspId = 'wallet1';
    entity.homeId = null;
    entity.transactionRequestId = 'tr-1';
    entity.payerFspId = 'wallet1';
    entity.payerIdType = PartyIdType.Msisdn;
    entity.payerIdValue = '231770000001';
    entity.payerIdSubValue = null;
    entity.payeeFspId = 'wallet2';
    entity.payeeIdType = PartyIdType.AccountId;
    entity.payeeIdValue = 'TAX-1';
    entity.payeeDisplayName = 'Revenue';
    entity.amount = '100';
    entity.currency = Currency.Usd;
    entity.note = null;
    entity.expiration = new Date(Date.now() + 60_000);
    entity.transactionRequestState = null;
    entity.status = RequestToPayStatus.Open;
    entity.reason = null;
    entity.errorCode = null;
    entity.errorMessage = null;
    entity.requestHash = null;
    entity.openHomeId = null;
    entity.completedTransferId = null;
    entity.completedAt = null;
    entity.createdAt = new Date();
    entity.updatedAt = new Date();
    return entity;
}

function waitingAttempt(): RequestToPayAttempt {
    const attempt = new RequestToPayAttempt();
    attempt.id = '20';
    attempt.requestToPayId = '10';
    attempt.homeTransactionId = 'home-1';
    attempt.quoteId = 'transfer-1';
    attempt.transferId = 'transfer-1';
    attempt.state = RequestToPayAttemptState.WaitingForQuoteAcceptance;
    attempt.transferState = null;
    attempt.errorCode = null;
    attempt.errorMessage = null;
    attempt.quoteJson = null;
    attempt.backendNotified = false;
    attempt.checkCount = 0;
    attempt.lastCheckedAt = null;
    attempt.createdAt = new Date();
    attempt.updatedAt = new Date();
    return attempt;
}

function cache(): RequestToPayTransferCache {
    const transferAmount = new Money();
    transferAmount.amount = '100';
    transferAmount.currency = Currency.Usd;

    const quotes = new QuotesIDPutResponse();
    quotes.transferAmount = transferAmount;
    quotes.payeeReceiveAmount = transferAmount;
    quotes.expiration = new Date(Date.now() + 60_000).toISOString();
    quotes.ilpPacket = 'ilp';
    quotes.condition = 'condition';

    const value = new RequestToPayTransferCache();
    value.transactionRequestId = 'tr-1';
    value.transferId = 'transfer-1';
    value.quoteId = 'transfer-1';
    value.homeTransactionId = 'home-1';
    value.payerFsp = 'wallet1';
    value.payeeFsp = 'wallet2';
    value.payer = party('wallet1', '231770000001');
    value.payee = party('wallet2', 'TAX-1');
    value.amountType = AmountType.Receive;
    value.amount = '100';
    value.currency = Currency.Usd;
    value.quotes = quotes;
    value.initiatedTimestamp = new Date().toISOString();
    return value;
}

function createHandler(options: {
    acceptQuote: boolean;
    transferState?: TransferState;
}) {
    const entity = openPayerEntity();
    const attempt = waitingAttempt();
    const session = cache();
    const published: TransactionMessage[] = [];
    const putBodies: TransactionRequestsIDPutResponse[] = [];
    let postedTransfer: TransfersPostRequest | undefined;
    let deleted = false;

    const transferCallback = new TransfersIDPutResponse();
    transferCallback.transferState = options.transferState ?? TransferState.Reserved;
    transferCallback.completedTimestamp = '2026-12-07T17:18:04.566Z';

    const handler = new PutRequestToPayTransferHandler(
        {
            settings: {
                transfersUrl: 'http://transfers',
                transactionRequestsUrl: 'http://trs',
            },
            async postTransfers(
                _url: string,
                _headers: unknown,
                body: TransfersPostRequest,
            ): Promise<void> {
                postedTransfer = body;
            },
            async putTransactionRequests(
                _url: string,
                _headers: unknown,
                _id: string,
                body: TransactionRequestsIDPutResponse,
            ): Promise<void> {
                putBodies.push(body);
            },
        } as never,
        {
            waitFor() {
                return {
                    promise: Promise.resolve(transferCallback),
                    cancel(): void {},
                };
            },
        } as never,
        {
            async acquireLock(): Promise<string> {
                return 'lock';
            },
            async releaseLock(): Promise<void> {},
            async get(): Promise<RequestToPayTransferCache> {
                return session;
            },
            async delete(): Promise<void> {
                deleted = true;
            },
        } as never,
        {
            async findByTransactionRequestId(): Promise<RequestToPay> {
                return entity;
            },
            async save(value: RequestToPay): Promise<RequestToPay> {
                Object.assign(entity, value);
                return entity;
            },
        } as never,
        {
            async findLatestByRequestToPayId(): Promise<RequestToPayAttempt> {
                return attempt;
            },
            async save(value: RequestToPayAttempt): Promise<RequestToPayAttempt> {
                Object.assign(attempt, value);
                return attempt;
            },
        } as never,
        {
            validate(): void {},
        } as never,
        {
            async publish(message: TransactionMessage): Promise<void> {
                published.push(message);
            },
        } as never,
    );

    return {
        handler,
        entity,
        attempt,
        published,
        putBodies,
        get postedTransfer(): TransfersPostRequest | undefined {
            return postedTransfer;
        },
        get deleted(): boolean {
            return deleted;
        },
        acceptQuote: options.acceptQuote,
    };
}

describe('PutRequestToPayTransferHandler', () => {
    it('declines by PUT REJECTED, marks payer REJECTED, and audits Transfers error', async () => {
        const fixture = createHandler({acceptQuote: false});

        const output = await fixture.handler.execute(
            new PutRequestToPayTransferCommand(
                new PutRequestToPayTransferCommand.Input('wallet1', 'tr-1', false),
            ),
        );

        assert.equal(output.response.currentState, RequestToPayAttemptState.Rejected);
        assert.equal(fixture.entity.status, RequestToPayStatus.Rejected);
        assert.equal(fixture.entity.reason, 'PAYER_DECLINED');
        assert.equal(fixture.attempt.state, RequestToPayAttemptState.Rejected);
        assert.equal(fixture.putBodies[0]?.transactionRequestState, TransactionRequestState.Rejected);
        assert.equal(fixture.deleted, true);

        assert.equal(fixture.published.length, 2);
        assert.equal(fixture.published[0]!.phase, TransactionMessage.InvocationPhase.Transfers);
        assert.equal(fixture.published[0]!.action, TransactionMessage.InvocationAction.Request);
        assert.equal(fixture.published[1]!.phase, TransactionMessage.InvocationPhase.Transfers);
        assert.equal(fixture.published[1]!.action, TransactionMessage.InvocationAction.Error);
    });

    it('accepts RESERVED as COMPLETED, audits Transfers response, and notifies payee ACCEPTED', async () => {
        const fixture = createHandler({
            acceptQuote: true,
            transferState: TransferState.Reserved,
        });

        const output = await fixture.handler.execute(
            new PutRequestToPayTransferCommand(
                new PutRequestToPayTransferCommand.Input('wallet1', 'tr-1', true),
            ),
        );

        assert.equal(output.response.currentState, RequestToPayAttemptState.Completed);
        assert.equal(fixture.entity.status, RequestToPayStatus.Completed);
        assert.equal(fixture.entity.completedTransferId, 'transfer-1');
        assert.equal(fixture.entity.transactionRequestState, TransactionRequestState.Accepted);
        assert.equal(fixture.attempt.state, RequestToPayAttemptState.Completed);
        assert.ok(fixture.postedTransfer);
        assert.equal(fixture.deleted, true);

        assert.equal(fixture.published.length, 2);
        assert.equal(fixture.published[0]!.action, TransactionMessage.InvocationAction.Request);
        assert.equal(fixture.published[1]!.action, TransactionMessage.InvocationAction.Response);

        assert.equal(fixture.putBodies.length, 1);
        assert.equal(fixture.putBodies[0]?.transactionRequestState, TransactionRequestState.Accepted);
        assert.equal(fixture.putBodies[0]?.transactionId, 'transfer-1');
    });

    it('treats ABORTED transfer callback as failure and audits Transfers error', async () => {
        const fixture = createHandler({
            acceptQuote: true,
            transferState: TransferState.Aborted,
        });

        const output = await fixture.handler.execute(
            new PutRequestToPayTransferCommand(
                new PutRequestToPayTransferCommand.Input('wallet1', 'tr-1', true),
            ),
        );

        assert.equal(output.response.currentState, RequestToPayAttemptState.Aborted);
        assert.equal(fixture.entity.status, RequestToPayStatus.Open);
        assert.equal(fixture.attempt.state, RequestToPayAttemptState.Aborted);
        assert.equal(fixture.published.at(-1)?.action, TransactionMessage.InvocationAction.Error);
        assert.equal(fixture.putBodies.length, 0);
    });
});
