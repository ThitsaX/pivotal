import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {TransactionMessage} from '../../../../../packages/core/audit/common';
import {PostRequestToPayTransferCommand} from '../../../../../packages/core/outbound/domain/command/post-request-to-pay-transfer.command';
import {PostRequestToPayTransferHandler} from '../../../../../packages/core/outbound/domain/command/post-request-to-pay-transfer.handler';
import {RequestToPayTransferRequest} from '../../../../../packages/core/outbound/domain/dto';
import {
    RequestToPay,
    RequestToPayAttempt,
    RequestToPayAttemptState,
    RequestToPayRole,
    RequestToPayStatus,
} from '../../../../../packages/core/outbound/domain/model';
import {
    Currency,
    Money,
    PartyIdType,
    QuotesIDPutResponse,
    QuotesPostRequest,
    TransactionInitiator,
    TransactionInitiatorType,
    TransactionScenario,
} from '../../../../../packages/shared/fspiop';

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
    entity.note = 'note';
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

function quoteCallback(): QuotesIDPutResponse {
    const transferAmount = new Money();
    transferAmount.amount = '100';
    transferAmount.currency = Currency.Usd;

    const quote = new QuotesIDPutResponse();
    quote.transferAmount = transferAmount;
    quote.payeeReceiveAmount = transferAmount;
    quote.expiration = new Date(Date.now() + 60_000).toISOString();
    quote.ilpPacket = 'ilp';
    quote.condition = 'condition';
    return quote;
}

function createHandler() {
    const entity = openPayerEntity();
    const savedAttempts: RequestToPayAttempt[] = [];
    const published: TransactionMessage[] = [];
    let postedQuote: QuotesPostRequest | undefined;
    let cached: unknown;

    const handler = new PostRequestToPayTransferHandler(
        {
            settings: {quotesUrl: 'http://quotes'},
            async postQuotes(
                _url: string,
                _headers: unknown,
                body: QuotesPostRequest,
            ): Promise<void> {
                postedQuote = body;
            },
        } as never,
        {
            waitFor() {
                return {
                    promise: Promise.resolve({
                        response: quoteCallback(),
                        iso20022QuoteResponse: undefined,
                    }),
                    cancel(): void {},
                };
            },
        } as never,
        {
            async acquireLock(): Promise<string> {
                return 'lock';
            },
            async releaseLock(): Promise<void> {},
            async set(_key: string, value: unknown): Promise<void> {
                cached = value;
            },
            async delete(): Promise<void> {},
        } as never,
        {
            async findByTransactionRequestId(): Promise<RequestToPay> {
                return entity;
            },
            async save(): Promise<RequestToPay> {
                return entity;
            },
        } as never,
        {
            async hasInProgressAttempt(): Promise<boolean> {
                return false;
            },
            async save(attempt: RequestToPayAttempt): Promise<RequestToPayAttempt> {
                savedAttempts.push(attempt);
                return attempt;
            },
        } as never,
        {
            async publish(message: TransactionMessage): Promise<void> {
                published.push(message);
            },
        } as never,
    );

    return {
        handler,
        published,
        savedAttempts,
        get postedQuote(): QuotesPostRequest | undefined {
            return postedQuote;
        },
        get cached(): unknown {
            return cached;
        },
    };
}

describe('PostRequestToPayTransferHandler', () => {
    it('quotes with quoteId = transferId, REQUEST_TO_PAY subScenario, and audits Quotes', async () => {
        const fixture = createHandler();
        const request = new RequestToPayTransferRequest();
        request.transactionRequestId = 'tr-1';
        request.homeTransactionId = 'home-1';

        const output = await fixture.handler.execute(
            new PostRequestToPayTransferCommand(
                new PostRequestToPayTransferCommand.Input('wallet1', request),
            ),
        );

        assert.equal(output.response.currentState, RequestToPayAttemptState.WaitingForQuoteAcceptance);
        assert.ok(fixture.postedQuote);
        assert.equal(fixture.postedQuote.transactionRequestId, 'tr-1');
        assert.equal(fixture.postedQuote.quoteId, output.response.transferId);
        assert.equal(fixture.postedQuote.transactionId, output.response.transferId);
        assert.notEqual(fixture.postedQuote.transactionRequestId, output.response.transferId);
        assert.equal(fixture.postedQuote.transactionType.scenario, TransactionScenario.Payment);
        assert.equal(fixture.postedQuote.transactionType.subScenario, 'REQUEST_TO_PAY');
        assert.equal(fixture.postedQuote.transactionType.initiator, TransactionInitiator.Payee);
        assert.equal(
            fixture.postedQuote.transactionType.initiatorType,
            TransactionInitiatorType.Business,
        );

        assert.equal(fixture.published.length, 2);
        assert.equal(fixture.published[0]!.phase, TransactionMessage.InvocationPhase.Quotes);
        assert.equal(fixture.published[0]!.action, TransactionMessage.InvocationAction.Request);
        assert.equal(fixture.published[1]!.phase, TransactionMessage.InvocationPhase.Quotes);
        assert.equal(fixture.published[1]!.action, TransactionMessage.InvocationAction.Response);
        assert.equal(
            (fixture.published[0]!.content as TransactionMessage.QuotesContent).correlationId,
            output.response.transferId,
        );

        const lastAttempt = fixture.savedAttempts.at(-1);
        assert.equal(lastAttempt?.state, RequestToPayAttemptState.WaitingForQuoteAcceptance);
        assert.equal(lastAttempt?.quoteId, lastAttempt?.transferId);
        assert.ok(fixture.cached);
        const cached = fixture.cached as {quoteId?: string; transferId?: string};
        assert.equal(cached.quoteId, cached.transferId);
    });
});
