import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {HandlePutTransactionRequestsCommand} from '../../packages/core/inbound/domain/command/payee/handle-put-transaction-requests.command';
import {HandlePutTransactionRequestsHandler} from '../../packages/core/inbound/domain/command/payee/handle-put-transaction-requests.handler';
import {HandlePutTransactionRequestsErrorCommand} from '../../packages/core/inbound/domain/command/payee/handle-put-transaction-requests-error.command';
import {HandlePutTransactionRequestsErrorHandler} from '../../packages/core/inbound/domain/command/payee/handle-put-transaction-requests-error.handler';
import {PostRequestToPayCommand} from '../../packages/core/outbound/domain/command/post-request-to-pay.command';
import {PostRequestToPayHandler} from '../../packages/core/outbound/domain/command/post-request-to-pay.handler';
import {AmountDecimalValidator} from '../../packages/core/outbound/domain/component';
import {RequestToPayParty, RequestToPayRequest} from '../../packages/core/outbound/domain/dto';
import {
    RequestToPay,
    RequestToPayRole,
    RequestToPayStatus,
} from '../../packages/core/outbound/domain/model';
import {GetRequestToPayQuery} from '../../packages/core/outbound/domain/query/get-request-to-pay.query';
import {GetRequestToPayHandler} from '../../packages/core/outbound/domain/query/get-request-to-pay.handler';
import {
    Currency,
    ErrorInformation,
    ErrorInformationObject,
    FspiopErrors,
    FspiopException,
    PartyIdType,
    TransactionRequestState,
    TransactionRequestsIDPutResponse,
    TransactionRequestsPostRequest,
} from '../../packages/shared/fspiop';

/**
 * MOJ-1319 integration seam: bank POST requesttopay waits on the same subject
 * that inbound PUT /transactionRequests (or .../error) publishes — without Docker/NATS.
 */

type PendingEntry = {
    readonly successSubject: string;
    readonly subjects: readonly string[];
    readonly resolve: (payload: unknown) => void;
    readonly reject: (error: unknown) => void;
    timer: ReturnType<typeof setTimeout> | null;
};

type TestWaiter<T> = {
    readonly promise: Promise<T>;
    cancel(): void;
};

class InMemoryFspiopBus {
    private readonly pending = new Map<string, Set<PendingEntry>>();

    waitFor<T>(
        successSubject: string,
        errorSubject: string,
        hubErrorSubject?: string,
        timeoutMs = 5_000,
    ): TestWaiter<T> {
        let entry!: PendingEntry;

        const promise = new Promise<T>((resolve, reject) => {
            entry = {
                successSubject,
                subjects: [successSubject, errorSubject, ...(hubErrorSubject ? [hubErrorSubject] : [])],
                resolve: (payload) => resolve(payload as T),
                reject,
                timer: null,
            };

            entry.timer = setTimeout(() => {
                this.remove(entry);
                reject(
                    new FspiopException(
                        FspiopErrors.SERVER_TIMED_OUT,
                        `No FSPIOP callback on '${successSubject}' within ${timeoutMs}ms.`,
                    ),
                );
            }, timeoutMs);

            for (const subject of entry.subjects) {
                let set = this.pending.get(subject);
                if (set == null) {
                    set = new Set();
                    this.pending.set(subject, set);
                }
                set.add(entry);
            }
        });
        promise.catch(() => undefined);

        return {
            promise,
            cancel: () => this.remove(entry),
        };
    }

    async publishSuccess<T>(subject: string, response: T): Promise<void> {
        this.dispatch(subject, response, true);
    }

    async publishError(subject: string, error: ErrorInformationObject): Promise<void> {
        this.dispatch(subject, error, false);
    }

    private dispatch(subject: string, payload: unknown, success: boolean): void {
        const waiters = this.pending.get(subject);
        if (waiters == null || waiters.size === 0) {
            return;
        }

        if (success) {
            for (const entry of Array.from(waiters)) {
                this.remove(entry);
                entry.resolve(payload);
            }
            return;
        }

        const first = waiters.values().next().value!;
        this.remove(first);
        const info = (payload as ErrorInformationObject).errorInformation;
        const code = info?.errorCode ?? '';
        const desc = info?.errorDescription ?? 'Unknown FSPIOP error.';
        const errorDef = FspiopErrors.find(code) ?? FspiopErrors.GENERIC_SERVER_ERROR;
        first.reject(new FspiopException(errorDef, desc, info?.extensionList));
    }

    private remove(entry: PendingEntry): void {
        for (const subject of entry.subjects) {
            const set = this.pending.get(subject);
            set?.delete(entry);
            if (set?.size === 0) {
                this.pending.delete(subject);
            }
        }
        if (entry.timer != null) {
            clearTimeout(entry.timer);
            entry.timer = null;
        }
    }
}

class InMemoryRequestToPayRepository {
    readonly rows: RequestToPay[] = [];
    private nextId = 1;

    async findOpenByFspAndHomeId(fspId: string, homeId: string): Promise<RequestToPay | null> {
        return this.rows.find(
            (row) => row.fspId === fspId && row.openHomeId === homeId && row.role === RequestToPayRole.Payee,
        ) ?? null;
    }

    async findByTransactionRequestId(
        fspId: string,
        transactionRequestId: string,
        role?: RequestToPayRole,
    ): Promise<RequestToPay | null> {
        return this.rows.find(
            (row) =>
                row.fspId === fspId
                && row.transactionRequestId === transactionRequestId
                && (role == null || row.role === role),
        ) ?? null;
    }

    async save(entity: RequestToPay): Promise<RequestToPay> {
        if (entity.id == null || entity.id === '') {
            entity.id = String(this.nextId++);
            this.rows.push(entity);
            return entity;
        }

        const index = this.rows.findIndex((row) => row.id === entity.id);
        if (index >= 0) {
            this.rows[index] = entity;
        } else {
            this.rows.push(entity);
        }
        return entity;
    }
}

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
    request.homeR2PTxId = `home-${Date.now()}`;
    request.payer = payer;
    request.payee = payee;
    request.amount = '100.00';
    request.currency = Currency.Usd;
    request.expiration = new Date(Date.now() + 60_000).toISOString();
    request.note = 'tax';
    return request;
}

function errorObject(code: string, description: string): ErrorInformationObject {
    const info = new ErrorInformation();
    info.errorCode = code;
    info.errorDescription = description;
    const body = new ErrorInformationObject();
    body.errorInformation = info;
    return body;
}

describe('MOJ-1319 request-to-pay integration loop', () => {
    it('POST requesttopay → inbound PUT RECEIVED → bank OPEN, then GET matches', async () => {
        const bus = new InMemoryFspiopBus();
        const repository = new InMemoryRequestToPayRepository();

        const putHandler = new HandlePutTransactionRequestsHandler(bus as never, repository as never);
        const postHandler = new PostRequestToPayHandler(
            {
                settings: {
                    transactionRequestsUrl: 'http://trs',
                    switchId: 'hub',
                },
                async postTransactionRequests(
                    _url: string,
                    _headers: unknown,
                    body: TransactionRequestsPostRequest,
                ): Promise<void> {
                    const callback = new TransactionRequestsIDPutResponse();
                    callback.transactionRequestState = TransactionRequestState.Received;
                    await putHandler.execute(
                        new HandlePutTransactionRequestsCommand(
                            new HandlePutTransactionRequestsCommand.Input(
                                null,
                                'wallet1',
                                'wallet2',
                                body.transactionRequestId,
                                callback,
                            ),
                        ),
                    );
                },
            } as never,
            bus as never,
            repository as never,
            new AmountDecimalValidator(2),
        );
        const getHandler = new GetRequestToPayHandler(repository as never);

        const output = await postHandler.execute(
            new PostRequestToPayCommand(
                new PostRequestToPayCommand.Input('wallet2', buildRequest()),
            ),
        );

        assert.equal(output.response.status, RequestToPayStatus.Open);
        assert.ok(output.response.transactionRequestId.length > 0);

        const getOutput = await getHandler.execute(
            new GetRequestToPayQuery(
                new GetRequestToPayQuery.Input('wallet2', output.response.transactionRequestId),
            ),
        );

        assert.equal(getOutput.response.status, RequestToPayStatus.Open);
        assert.equal(getOutput.response.homeR2PTxId, output.response.homeR2PTxId);
        assert.equal(
            getOutput.response.transactionRequestId,
            output.response.transactionRequestId,
        );
    });

    it('POST requesttopay → inbound PUT error → bank fails', async () => {
        const bus = new InMemoryFspiopBus();
        const repository = new InMemoryRequestToPayRepository();

        const errorHandler = new HandlePutTransactionRequestsErrorHandler(
            bus as never,
            repository as never,
        );
        const postHandler = new PostRequestToPayHandler(
            {
                settings: {
                    transactionRequestsUrl: 'http://trs',
                    switchId: 'hub',
                },
                async postTransactionRequests(
                    _url: string,
                    _headers: unknown,
                    body: TransactionRequestsPostRequest,
                ): Promise<void> {
                    await errorHandler.execute(
                        new HandlePutTransactionRequestsErrorCommand(
                            new HandlePutTransactionRequestsErrorCommand.Input(
                                null,
                                'wallet1',
                                'wallet2',
                                body.transactionRequestId,
                                errorObject(
                                    FspiopErrors.INTERNAL_SERVER_ERROR.errorType.code,
                                    'payer rejected upstream',
                                ),
                            ),
                        ),
                    );
                },
            } as never,
            bus as never,
            repository as never,
            new AmountDecimalValidator(2),
        );

        await assert.rejects(
            () => postHandler.execute(
                new PostRequestToPayCommand(
                    new PostRequestToPayCommand.Input('wallet2', buildRequest()),
                ),
            ),
            (error: unknown) => {
                assert.ok(error instanceof FspiopException);
                assert.equal(
                    error.errorDefinition.errorType.code,
                    FspiopErrors.INTERNAL_SERVER_ERROR.errorType.code,
                );
                return true;
            },
        );

        const last = repository.rows.at(-1);
        assert.equal(last?.status, RequestToPayStatus.Failed);
        assert.equal(last?.openHomeId, null);
    });
});
