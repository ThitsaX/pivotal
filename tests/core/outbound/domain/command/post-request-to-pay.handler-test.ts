import * as assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {describe, it} from 'node:test';
import {PostRequestToPayCommand} from '../../../../../packages/core/outbound/domain/command/post-request-to-pay.command';
import {PostRequestToPayHandler} from '../../../../../packages/core/outbound/domain/command/post-request-to-pay.handler';
import {AmountDecimalValidator} from '../../../../../packages/core/outbound/domain/component';
import {RequestToPayParty, RequestToPayRequest} from '../../../../../packages/core/outbound/domain/dto';
import {
    RequestToPay,
    RequestToPayRole,
    RequestToPayStatus,
} from '../../../../../packages/core/outbound/domain/model';
import {
    Currency,
    FspiopException,
    FspiopErrors,
    PartyIdType,
    TransactionInitiator,
    TransactionInitiatorType,
    TransactionRequestState,
    TransactionRequestsIDPutResponse,
    TransactionRequestsPostRequest,
    TransactionScenario,
} from '../../../../../packages/shared/fspiop';

function buildRequest(): RequestToPayRequest {
    const payer = new RequestToPayParty();
    payer.fspId = 'wallet1';
    payer.idType = PartyIdType.Msisdn;
    payer.idValue = '231770000001';

    const payee = new RequestToPayParty();
    payee.idType = PartyIdType.AccountId;
    payee.idValue = 'TAX-1';
    payee.displayName = 'Revenue';

    const request = new RequestToPayRequest();
    request.homeR2PTxId = 'home-r2p-1';
    request.payer = payer;
    request.payee = payee;
    request.amount = '100.00';
    request.currency = Currency.Usd;
    request.expiration = new Date(Date.now() + 60_000).toISOString();
    request.note = 'tax';
    return request;
}

function hashRequest(request: RequestToPayRequest): string {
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

function receivedCallback(): TransactionRequestsIDPutResponse {
    const callback = new TransactionRequestsIDPutResponse();
    callback.transactionRequestState = TransactionRequestState.Received;
    return callback;
}

type FixtureOptions = {
    existing?: RequestToPay | null;
    callback?: TransactionRequestsIDPutResponse | Error;
    postError?: Error;
};

function createFixture(options: FixtureOptions = {}) {
    const saved: RequestToPay[] = [];
    let postedBody: TransactionRequestsPostRequest | undefined;
    let postedUrl: string | undefined;
    let cancelled = false;
    const existing = options.existing === undefined ? null : options.existing;

    const handler = new PostRequestToPayHandler(
        {
            settings: {
                transactionRequestsUrl: 'http://trs',
                switchId: 'hub',
            },
            async postTransactionRequests(
                url: string,
                _headers: unknown,
                body: TransactionRequestsPostRequest,
            ): Promise<void> {
                if (options.postError != null) {
                    throw options.postError;
                }
                postedUrl = url;
                postedBody = body;
            },
        } as never,
        {
            waitFor() {
                return {
                    promise: options.callback instanceof Error
                        ? Promise.reject(options.callback)
                        : Promise.resolve(options.callback ?? receivedCallback()),
                    cancel(): void {
                        cancelled = true;
                    },
                };
            },
        } as never,
        {
            async findOpenByFspAndHomeId(): Promise<RequestToPay | null> {
                return existing;
            },
            async save(entity: RequestToPay): Promise<RequestToPay> {
                saved.push(entity);
                return entity;
            },
            async findByTransactionRequestId(
                _fspId: string,
                transactionRequestId: string,
            ): Promise<RequestToPay | null> {
                return saved.find((row) => row.transactionRequestId === transactionRequestId) ?? null;
            },
        } as never,
        new AmountDecimalValidator(2),
    );

    return {
        handler,
        saved,
        get postedBody(): TransactionRequestsPostRequest | undefined {
            return postedBody;
        },
        get postedUrl(): string | undefined {
            return postedUrl;
        },
        get cancelled(): boolean {
            return cancelled;
        },
    };
}

describe('PostRequestToPayHandler', () => {
    it('posts Hub body, waits for RECEIVED, and returns OPEN', async () => {
        const fixture = createFixture();
        const request = buildRequest();

        const output = await fixture.handler.execute(
            new PostRequestToPayCommand(
                new PostRequestToPayCommand.Input('wallet2', request),
            ),
        );

        assert.equal(fixture.postedUrl, 'http://trs');
        assert.ok(fixture.postedBody);
        assert.equal(fixture.postedBody.amount.amount, '100.00');
        assert.equal(fixture.postedBody.amount.currency, Currency.Usd);
        assert.equal(fixture.postedBody.payer.fspId, 'wallet1');
        assert.equal(fixture.postedBody.payee.partyIdInfo.fspId, 'wallet2');
        assert.equal(fixture.postedBody.transactionType.scenario, TransactionScenario.Payment);
        assert.equal(fixture.postedBody.transactionType.initiator, TransactionInitiator.Payee);
        assert.equal(
            fixture.postedBody.transactionType.initiatorType,
            TransactionInitiatorType.Business,
        );

        assert.equal(output.response.status, RequestToPayStatus.Open);
        assert.equal(output.response.homeR2PTxId, 'home-r2p-1');
        assert.equal(output.response.transactionRequestId, fixture.postedBody.transactionRequestId);
        assert.equal(
            fixture.saved.at(-1)?.transactionRequestState,
            TransactionRequestState.Received,
        );
    });

    it('returns the existing open request when the body hash matches', async () => {
        const request = buildRequest();
        const existing = new RequestToPay();
        existing.role = RequestToPayRole.Payee;
        existing.fspId = 'wallet2';
        existing.homeId = request.homeR2PTxId;
        existing.transactionRequestId = 'existing-tr';
        existing.payerFspId = 'wallet1';
        existing.payerIdType = request.payer.idType;
        existing.payerIdValue = request.payer.idValue;
        existing.payerIdSubValue = null;
        existing.payeeFspId = 'wallet2';
        existing.payeeIdType = request.payee.idType;
        existing.payeeIdValue = request.payee.idValue;
        existing.payeeDisplayName = request.payee.displayName ?? null;
        existing.amount = request.amount;
        existing.currency = request.currency;
        existing.note = request.note ?? null;
        existing.expiration = new Date(request.expiration);
        existing.transactionRequestState = TransactionRequestState.Received;
        existing.status = RequestToPayStatus.Open;
        existing.reason = null;
        existing.errorCode = null;
        existing.errorMessage = null;
        existing.requestHash = hashRequest(request);
        existing.openHomeId = request.homeR2PTxId;
        existing.completedTransferId = null;
        existing.completedAt = null;
        existing.createdAt = new Date('2030-01-01T00:00:00.000Z');
        existing.updatedAt = new Date('2030-01-01T00:00:00.000Z');

        const fixture = createFixture({existing});
        const output = await fixture.handler.execute(
            new PostRequestToPayCommand(
                new PostRequestToPayCommand.Input('wallet2', request),
            ),
        );

        assert.equal(output.response.transactionRequestId, 'existing-tr');
        assert.equal(fixture.postedBody, undefined);
        assert.equal(fixture.saved.length, 0);
    });

    it('rejects a conflicting open request for the same homeR2PTxId', async () => {
        const request = buildRequest();
        const existing = new RequestToPay();
        existing.requestHash = 'different-hash';
        existing.homeId = request.homeR2PTxId;
        existing.status = RequestToPayStatus.Open;

        const fixture = createFixture({existing});

        await assert.rejects(
            () => fixture.handler.execute(
                new PostRequestToPayCommand(
                    new PostRequestToPayCommand.Input('wallet2', request),
                ),
            ),
            (error: unknown) => {
                assert.ok(error instanceof FspiopException);
                assert.equal(
                    error.errorDefinition.errorType.code,
                    FspiopErrors.MODIFIED_REQUEST.errorType.code,
                );
                return true;
            },
        );
        assert.equal(fixture.postedBody, undefined);
    });

    it('rejects expiration that is not in the future', async () => {
        const fixture = createFixture();
        const request = buildRequest();
        request.expiration = new Date(Date.now() - 1_000).toISOString();

        await assert.rejects(
            () => fixture.handler.execute(
                new PostRequestToPayCommand(
                    new PostRequestToPayCommand.Input('wallet2', request),
                ),
            ),
            (error: unknown) => {
                assert.ok(error instanceof FspiopException);
                assert.equal(
                    error.errorDefinition.errorType.code,
                    FspiopErrors.GENERIC_VALIDATION_ERROR.errorType.code,
                );
                return true;
            },
        );
    });

    it('keeps SENT when the callback times out', async () => {
        const fixture = createFixture({
            callback: new FspiopException(FspiopErrors.SERVER_TIMED_OUT, 'timed out'),
        });
        const request = buildRequest();

        const output = await fixture.handler.execute(
            new PostRequestToPayCommand(
                new PostRequestToPayCommand.Input('wallet2', request),
            ),
        );

        assert.equal(output.response.status, RequestToPayStatus.Sent);
        assert.equal(fixture.saved.at(-1)?.status, RequestToPayStatus.Sent);
        assert.equal(fixture.saved.at(-1)?.transactionRequestState, null);
    });

    it('marks FAILED and cancels the waiter when Hub POST fails', async () => {
        const fixture = createFixture({
            postError: new FspiopException(FspiopErrors.COMMUNICATION_ERROR, 'down'),
        });
        const request = buildRequest();

        await assert.rejects(
            () => fixture.handler.execute(
                new PostRequestToPayCommand(
                    new PostRequestToPayCommand.Input('wallet2', request),
                ),
            ),
            (error: unknown) => {
                assert.ok(error instanceof FspiopException);
                assert.equal(
                    error.errorDefinition.errorType.code,
                    FspiopErrors.COMMUNICATION_ERROR.errorType.code,
                );
                return true;
            },
        );

        assert.equal(fixture.cancelled, true);
        assert.equal(fixture.saved.at(-1)?.status, RequestToPayStatus.Failed);
    });
});
