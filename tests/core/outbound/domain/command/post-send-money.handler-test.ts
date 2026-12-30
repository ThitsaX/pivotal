import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {TransactionMessage} from '../../../../../packages/core/audit/common';
import {TransferRequest} from '../../../../../packages/core/outbound/domain/cache';
import {PostSendMoneyCommand} from '../../../../../packages/core/outbound/domain/command/post-send-money.command';
import {PostSendMoneyHandler} from '../../../../../packages/core/outbound/domain/command/post-send-money.handler';
import {GovernmentPayerDisplayNameStore} from '../../../../../packages/core/outbound/domain/component/government-payer-display-name-store';
import {GovernmentPayerNameResolver} from '../../../../../packages/core/outbound/domain/component/government-payer-name-resolver';
import {FspParty, SendMoneyRequest} from '../../../../../packages/core/outbound/domain/dto';
import {
    AmountType,
    Currency,
    FspiopErrors,
    FspiopException,
    FspiopHeaders,
    FspiopPubSubSubjects,
    PartiesTypeIDPutResponse,
    PartyIdType,
    TransactionScenario,
} from '../../../../../packages/shared/fspiop';

function party(idType: PartyIdType, idValue: string, fspId?: string): FspParty {
    const value = new FspParty();
    value.idType = idType;
    value.idValue = idValue;
    value.fspId = fspId;
    return value;
}

function request(): SendMoneyRequest {
    const value = new SendMoneyRequest();
    value.homeTransactionId = 'home-transaction-1';
    value.from = party(PartyIdType.Msisdn, '2769100001', 'payerfsp');
    value.to = party(PartyIdType.Alias, 'merchant-123');
    value.amountType = AmountType.Send;
    value.currency = Currency.Usd;
    value.amount = '100';
    value.transactionType = TransactionScenario.Transfer;
    value.subScenario = 'PERSON_TO_BUSINESS';
    value.note = '';
    return value;
}

function callback(): PartiesTypeIDPutResponse {
    return {
        party: {
            partyIdInfo: {
                partyIdType: PartyIdType.Alias,
                partyIdentifier: 'merchant-123',
                fspId: 'resolvedfsp',
            },
            name: 'Merchant One',
        },
    } as PartiesTypeIDPutResponse;
}

class MapGovernmentPayerDisplayNameStore extends GovernmentPayerDisplayNameStore {
    constructor(private readonly names: ReadonlyMap<string, string>) {
        super();
    }

    get(fspId: string): string | undefined {
        return this.names.get(fspId);
    }
}

function createHandler(
    deps: {
        getParties?: (url: string, headers: Record<string, string>) => Promise<void>;
        waitFor?: <T>(successSubject: string, errorSubject: string) => Promise<T>;
        set?: (key: string, value: unknown) => Promise<void>;
        publish?: (message: TransactionMessage) => Promise<void>;
    } = {},
    names: ReadonlyMap<string, string> = new Map(),
): PostSendMoneyHandler {
    return new PostSendMoneyHandler(
        {
            settings: {partiesUrl: 'http://hub/parties', switchId: 'hub'},
            async getParties(url: string, headers: Record<string, string>): Promise<void> {
                if (deps.getParties != null) {
                    await deps.getParties(url, headers);
                }
            },
        } as never,
        {
            waitFor<T>(successSubject: string, errorSubject: string): {promise: Promise<T>; cancel(): void} {
                const promise = deps.waitFor != null
                    ? deps.waitFor<T>(successSubject, errorSubject)
                    : Promise.resolve(callback() as T);
                return {promise, cancel(): void {}};
            },
        } as never,
        {
            async set(key: string, value: unknown): Promise<void> {
                if (deps.set != null) {
                    await deps.set(key, value);
                }
            },
            async delete(): Promise<void> {},
        } as never,
        {
            async publish(message: TransactionMessage): Promise<void> {
                if (deps.publish != null) {
                    await deps.publish(message);
                }
            },
        } as never,
        {validate(): void {}} as never,
        new GovernmentPayerNameResolver(new MapGovernmentPayerDisplayNameStore(names)),
    );
}

describe('PostSendMoneyHandler optional payee FSP', () => {
    it('omits an empty destination and continues with the FSP resolved by party lookup', async () => {
        let requestHeaders: Record<string, string> | undefined;
        let cachedRequest: unknown;
        const auditMessages: Array<TransactionMessage> = [];
        const response = callback();

        const handler = createHandler({
            async getParties(_url: string, headers: Record<string, string>): Promise<void> {
                requestHeaders = headers;
            },
            waitFor<T>(successSubject: string, errorSubject: string): Promise<T> {
                assert.equal(
                    successSubject,
                    FspiopPubSubSubjects.Parties.forSuccess(
                        'payerfsp',
                        undefined,
                        PartyIdType.Alias,
                        'merchant-123',
                    ),
                );
                assert.equal(
                    errorSubject,
                    FspiopPubSubSubjects.Parties.forError(
                        'payerfsp',
                        undefined,
                        PartyIdType.Alias,
                        'merchant-123',
                    ),
                );
                return Promise.resolve(response as T);
            },
            async set(_key: string, value: unknown): Promise<void> {
                cachedRequest = value;
            },
            async publish(message: TransactionMessage): Promise<void> {
                auditMessages.push(message);
            },
        });

        const output = await handler.execute(new PostSendMoneyCommand(
            new PostSendMoneyCommand.Input('transfer-1', 'payerfsp', request()),
        ));

        assert.equal(requestHeaders?.[FspiopHeaders.Names.FSPIOP_DESTINATION], undefined);
        assert.equal((cachedRequest as {to: FspParty}).to.fspId, 'resolvedfsp');
        assert.equal((cachedRequest as {note?: string}).note, undefined);
        assert.equal(output.response.to?.fspId, 'resolvedfsp');
        assert.equal(auditMessages.length, 2);
        assert.equal((auditMessages[0]?.content as {payeeFsp?: string}).payeeFsp, '');
        assert.equal((auditMessages[0]?.content as {amountType?: string}).amountType, AmountType.Send);
        assert.equal((auditMessages[1]?.content as {payeeFsp?: string}).payeeFsp, 'resolvedfsp');
        assert.deepEqual((auditMessages[0]?.content as {request?: unknown}).request, {
            partyIdType: PartyIdType.Alias,
            partyId: 'merchant-123',
            subId: null,
        });
    });

    it('publishes payer name fields on the parties request before lookup', async () => {
        const auditMessages: Array<TransactionMessage> = [];
        const sendMoneyRequest = request();
        sendMoneyRequest.from.displayName = 'Aung Min';
        sendMoneyRequest.from.firstName = 'Aung';
        sendMoneyRequest.from.middleName = 'Kyaw';
        sendMoneyRequest.from.lastName = 'Min';
        let lookupStarted = false;

        const handler = createHandler({
            async getParties(): Promise<void> {
                lookupStarted = true;
                assert.equal(auditMessages.length, 1);
            },
            async publish(message: TransactionMessage): Promise<void> {
                auditMessages.push(message);
            },
        });

        await handler.execute(new PostSendMoneyCommand(
            new PostSendMoneyCommand.Input('transfer-1', 'payerfsp', sendMoneyRequest),
        ));

        const partiesRequest = auditMessages[0]?.content as {
            payerDisplayName?: string | null;
            payerFirstName?: string | null;
            payerMiddleName?: string | null;
            payerLastName?: string | null;
            request?: unknown;
        };

        assert.equal(lookupStarted, true);
        assert.equal(partiesRequest.payerDisplayName, 'Aung Min');
        assert.equal(partiesRequest.payerFirstName, 'Aung');
        assert.equal(partiesRequest.payerMiddleName, 'Kyaw');
        assert.equal(partiesRequest.payerLastName, 'Min');
        assert.deepEqual(partiesRequest.request, {
            partyIdType: PartyIdType.Alias,
            partyId: 'merchant-123',
            subId: null,
        });
        assert.equal((auditMessages[1]?.content as {payerDisplayName?: unknown}).payerDisplayName, undefined);
    });

    it('uses the same government payer name for the initial audit, cache and response across a refresh', async () => {
        let cachedRequest: TransferRequest | undefined;
        const sendMoneyRequest = request();
        sendMoneyRequest.subScenario = 'GOVERNMENT_TO_PERSON';
        const names = new Map([['payerfsp', 'Treasury']]);
        const events: TransactionMessage[] = [];

        const handler = createHandler({
            async publish(message) {
                events.push(message);
            },
            async getParties() {
                names.set('payerfsp', 'Updated Treasury');
            },
            async set(_key: string, value: unknown): Promise<void> {
                cachedRequest = value as TransferRequest;
            },
        }, names);

        const output = await handler.execute(new PostSendMoneyCommand(
            new PostSendMoneyCommand.Input('transfer-1', 'payerfsp', sendMoneyRequest),
        ));

        assert.equal((events[0].content as TransactionMessage.PartiesContent).payerDisplayName, 'Treasury');
        assert.equal(sendMoneyRequest.from.displayName, undefined);
        assert.notEqual(cachedRequest?.from, sendMoneyRequest.from);
        assert.equal(cachedRequest?.from.displayName, 'Treasury');
        assert.equal(cachedRequest?.payer.name, 'Treasury');
        assert.equal(output.response.from?.displayName, 'Treasury');
        assert.equal(cachedRequest?.from.idValue, '2769100001');
    });

    for (const [error, supplied, expected] of [
        [FspiopErrors.SERVER_TIMED_OUT, undefined, 'Treasury'],
        [FspiopErrors.PARTY_NOT_FOUND, 'Education Ministry', 'Education Ministry'],
    ] as const) {
        it(`audits the effective G2P payer name when lookup fails with ${error.errorType.code}`, async () => {
            const input = request();
            input.subScenario = 'GOVERNMENT_TO_PERSON_SALARY';
            input.from.displayName = supplied;
            input.from.firstName = 'Sender';
            const events: TransactionMessage[] = [];
            const handler = createHandler({
                async publish(message) {
                    events.push(message);
                },
                async waitFor() {
                    throw new FspiopException(error, 'Party lookup failed');
                },
            }, new Map([['payerfsp', 'Treasury']]));

            await assert.rejects(handler.execute(new PostSendMoneyCommand(
                new PostSendMoneyCommand.Input('transfer-1', 'payerfsp', input),
            )), (err: unknown) => err instanceof FspiopException && err.errorDefinition === error);

            const audit = events[0].content as TransactionMessage.PartiesContent;
            assert.equal(audit.payerDisplayName, expected);
            assert.equal(audit.payerFirstName, 'Sender');
            assert.equal(input.from.displayName, supplied);
        });
    }

    it('leaves the payer name blank when the source has none, even if the body names a configured DFSP', async () => {
        let cachedRequest: TransferRequest | undefined;
        const sendMoneyRequest = request();
        sendMoneyRequest.subScenario = 'GOVERNMENT_TO_PERSON';
        sendMoneyRequest.from.fspId = 'configuredfsp';
        sendMoneyRequest.from.idValue = 'configuredfsp';

        const handler = createHandler({
            async set(_key: string, value: unknown): Promise<void> {
                cachedRequest = value as TransferRequest;
            },
        }, new Map([['configuredfsp', 'Treasury']]));

        const output = await handler.execute(new PostSendMoneyCommand(
            new PostSendMoneyCommand.Input('transfer-1', 'payerfsp', sendMoneyRequest),
        ));

        assert.equal(cachedRequest?.from, sendMoneyRequest.from);
        assert.equal(cachedRequest?.from.displayName, undefined);
        assert.equal(cachedRequest?.payer.name, undefined);
        assert.equal(output.response.from?.displayName, undefined);
    });
});
