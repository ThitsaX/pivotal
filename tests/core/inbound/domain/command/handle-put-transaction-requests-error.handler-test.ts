import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {HandlePutTransactionRequestsErrorCommand} from '../../../../../packages/core/inbound/domain/command/payee/handle-put-transaction-requests-error.command';
import {HandlePutTransactionRequestsErrorHandler} from '../../../../../packages/core/inbound/domain/command/payee/handle-put-transaction-requests-error.handler';
import {
    RequestToPay,
    RequestToPayRole,
    RequestToPayStatus,
} from '../../../../../packages/core/outbound/domain';
import {
    Currency,
    ErrorInformation,
    ErrorInformationObject,
    PartyIdType,
    TransactionRequestState,
} from '../../../../../packages/shared/fspiop';

function payeeEntity(status: RequestToPayStatus = RequestToPayStatus.Sent): RequestToPay {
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

function errorBody(code: string, description: string): ErrorInformationObject {
    const info = new ErrorInformation();
    info.errorCode = code;
    info.errorDescription = description;
    const body = new ErrorInformationObject();
    body.errorInformation = info;
    return body;
}

function createHandler(entity: RequestToPay | null) {
    const published: Array<{subject: string; error: ErrorInformationObject}> = [];
    let saved: RequestToPay | undefined;

    const handler = new HandlePutTransactionRequestsErrorHandler(
        {
            async publishError(subject: string, error: ErrorInformationObject): Promise<void> {
                published.push({subject, error});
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

describe('HandlePutTransactionRequestsErrorHandler payee status sync', () => {
    it('publishes NATS error and marks a SENT payee row FAILED', async () => {
        const fixture = createHandler(payeeEntity(RequestToPayStatus.Sent));

        await fixture.handler.execute(
            new HandlePutTransactionRequestsErrorCommand(
                new HandlePutTransactionRequestsErrorCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    errorBody('2001', 'Payer core banking rejected the request-to-pay'),
                ),
            ),
        );

        assert.equal(fixture.published.length, 1);
        assert.match(fixture.published[0]!.subject, /transactionRequests-error:wallet2:tr-1$/);
        assert.equal(fixture.saved?.status, RequestToPayStatus.Failed);
        assert.equal(fixture.saved?.errorCode, '2001');
        assert.equal(fixture.saved?.errorMessage, 'Payer core banking rejected the request-to-pay');
        assert.equal(fixture.saved?.openHomeId, null);
    });

    it('marks an OPEN payee row FAILED when the error arrives after RECEIVED', async () => {
        const fixture = createHandler(payeeEntity(RequestToPayStatus.Open));

        await fixture.handler.execute(
            new HandlePutTransactionRequestsErrorCommand(
                new HandlePutTransactionRequestsErrorCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    errorBody('4101', 'Payer rejected transaction request'),
                ),
            ),
        );

        assert.equal(fixture.saved?.status, RequestToPayStatus.Failed);
        assert.equal(fixture.saved?.errorCode, '4101');
    });

    it('ignores the error when the payee row is already terminal', async () => {
        const fixture = createHandler(payeeEntity(RequestToPayStatus.Completed));

        await fixture.handler.execute(
            new HandlePutTransactionRequestsErrorCommand(
                new HandlePutTransactionRequestsErrorCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    errorBody('2001', 'late'),
                ),
            ),
        );

        assert.equal(fixture.published.length, 1);
        assert.equal(fixture.saved, undefined);
    });

    it('still publishes when no payee row exists', async () => {
        const fixture = createHandler(null);

        await fixture.handler.execute(
            new HandlePutTransactionRequestsErrorCommand(
                new HandlePutTransactionRequestsErrorCommand.Input(
                    null,
                    'wallet1',
                    'wallet2',
                    'tr-1',
                    errorBody('2001', 'missing row'),
                ),
            ),
        );

        assert.equal(fixture.published.length, 1);
        assert.equal(fixture.saved, undefined);
    });
});
