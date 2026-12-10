import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {HandlePutTransactionRequestsCommand} from '../../../../../packages/core/inbound/domain/command/payee/handle-put-transaction-requests.command';
import {HandlePutTransactionRequestsHandler} from '../../../../../packages/core/inbound/domain/command/payee/handle-put-transaction-requests.handler';
import {
    RequestToPay,
    RequestToPayRole,
    RequestToPayStatus,
} from '../../../../../packages/core/outbound/domain';
import {
    Currency,
    PartyIdType,
    TransactionRequestState,
    TransactionRequestsIDPutResponse,
} from '../../../../../packages/shared/fspiop';

function payeeEntity(status: RequestToPayStatus = RequestToPayStatus.Open): RequestToPay {
    const entity = new RequestToPay();
    entity.id = '1';
    entity.role = RequestToPayRole.Payee;
    entity.fspId = 'wallet2';
    entity.homeId = 'INV-1';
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
    entity.expiration = new Date('2026-12-31T00:00:00.000Z');
    entity.transactionRequestState = TransactionRequestState.Received;
    entity.status = status;
    entity.reason = null;
    entity.errorCode = null;
    entity.errorMessage = null;
    entity.requestHash = null;
    entity.openHomeId = 'INV-1';
    entity.completedTransferId = null;
    entity.completedAt = null;
    entity.createdAt = new Date('2026-12-01T00:00:00.000Z');
    entity.updatedAt = new Date('2026-12-01T00:00:00.000Z');
    return entity;
}

function createHandler(entity: RequestToPay | null) {
    const published: Array<{subject: string; response: TransactionRequestsIDPutResponse}> = [];
    let saved: RequestToPay | undefined;

    const handler = new HandlePutTransactionRequestsHandler(
        {
            async publishSuccess(subject: string, response: TransactionRequestsIDPutResponse): Promise<void> {
                published.push({subject, response});
            },
        } as never,
        {
            async findByTransactionRequestId(
                fspId: string,
                transactionRequestId: string,
                role: RequestToPayRole,
            ): Promise<RequestToPay | null> {
                assert.equal(fspId, 'wallet2');
                assert.equal(transactionRequestId, 'tr-1');
                assert.equal(role, RequestToPayRole.Payee);
                return entity;
            },
            async save(value: RequestToPay): Promise<RequestToPay> {
                saved = value;
                return value;
            },
        } as never,
    );

    return {
        handler,
        published,
        get saved(): RequestToPay | undefined {
            return saved;
        },
    };
}

describe('HandlePutTransactionRequestsHandler payee status sync', () => {
    it('publishes NATS success and maps RECEIVED to OPEN', async () => {
        const entity = payeeEntity(RequestToPayStatus.Sent);
        const fixture = createHandler(entity);
        const response = new TransactionRequestsIDPutResponse();
        response.transactionRequestState = TransactionRequestState.Received;

        await fixture.handler.execute(
            new HandlePutTransactionRequestsCommand(
                new HandlePutTransactionRequestsCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    response,
                ),
            ),
        );

        assert.equal(fixture.published.length, 1);
        assert.match(fixture.published[0]!.subject, /transactionRequests:wallet2:tr-1$/);
        assert.equal(fixture.saved?.status, RequestToPayStatus.Open);
        assert.equal(fixture.saved?.transactionRequestState, TransactionRequestState.Received);
    });

    it('maps REJECTED to REJECTED with PAYER_REJECTED and clears openHomeId', async () => {
        const fixture = createHandler(payeeEntity());
        const response = new TransactionRequestsIDPutResponse();
        response.transactionRequestState = TransactionRequestState.Rejected;

        await fixture.handler.execute(
            new HandlePutTransactionRequestsCommand(
                new HandlePutTransactionRequestsCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    response,
                ),
            ),
        );

        assert.equal(fixture.saved?.status, RequestToPayStatus.Rejected);
        assert.equal(fixture.saved?.reason, 'PAYER_REJECTED');
        assert.equal(fixture.saved?.openHomeId, null);
    });

    it('maps ACCEPTED to COMPLETED and stores completedTransferId', async () => {
        const fixture = createHandler(payeeEntity());
        const response = new TransactionRequestsIDPutResponse();
        response.transactionRequestState = TransactionRequestState.Accepted;
        response.transactionId = 'transfer-1';

        await fixture.handler.execute(
            new HandlePutTransactionRequestsCommand(
                new HandlePutTransactionRequestsCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    response,
                ),
            ),
        );

        assert.equal(fixture.saved?.status, RequestToPayStatus.Completed);
        assert.equal(fixture.saved?.completedTransferId, 'transfer-1');
        assert.equal(fixture.saved?.openHomeId, null);
        assert.ok(fixture.saved?.completedAt != null);
    });

    it('ignores callbacks when payee row is already terminal', async () => {
        const fixture = createHandler(payeeEntity(RequestToPayStatus.Completed));
        const response = new TransactionRequestsIDPutResponse();
        response.transactionRequestState = TransactionRequestState.Rejected;

        await fixture.handler.execute(
            new HandlePutTransactionRequestsCommand(
                new HandlePutTransactionRequestsCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    response,
                ),
            ),
        );

        assert.equal(fixture.published.length, 1);
        assert.equal(fixture.saved, undefined);
    });

    it('still publishes when no payee row exists', async () => {
        const fixture = createHandler(null);
        const response = new TransactionRequestsIDPutResponse();
        response.transactionRequestState = TransactionRequestState.Received;

        await fixture.handler.execute(
            new HandlePutTransactionRequestsCommand(
                new HandlePutTransactionRequestsCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    response,
                ),
            ),
        );

        assert.equal(fixture.published.length, 1);
        assert.equal(fixture.saved, undefined);
    });
});
