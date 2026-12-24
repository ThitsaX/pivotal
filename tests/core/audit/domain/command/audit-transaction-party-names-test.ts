import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {TransactionMessage} from '../../../../../packages/core/audit/common';
import {AuditPartiesErrorCommand} from '../../../../../packages/core/audit/domain/command/parties/audit-parties-error.command';
import {AuditPartiesRequestCommand} from '../../../../../packages/core/audit/domain/command/parties/audit-parties-request.command';
import {AuditPartiesResponseCommand} from '../../../../../packages/core/audit/domain/command/parties/audit-parties-response.command';
import {AuditQuotesErrorCommand} from '../../../../../packages/core/audit/domain/command/quotes/audit-quotes-error.command';
import {AuditQuotesRequestCommand} from '../../../../../packages/core/audit/domain/command/quotes/audit-quotes-request.command';
import {AuditTransactionMapper} from '../../../../../packages/core/audit/domain/command/transaction/audit-transaction.mapper';
import {PartyIdType, QuotesPostRequest} from '../../../../../packages/shared/fspiop';

const occurredAt = new Date('2026-02-01T00:00:00.000Z');

function partiesRequest(
    names: {
        payerDisplayName?: string | null;
        payerFirstName?: string | null;
        payerMiddleName?: string | null;
        payerLastName?: string | null;
    } = {},
): AuditPartiesRequestCommand.Input {
    return new AuditPartiesRequestCommand.Input(
        'corr-1',
        'payerfsp',
        'payeefsp',
        PartyIdType.Msisdn,
        '959250000001',
        null,
        PartyIdType.Msisdn,
        '959420000111',
        null,
        null,
        null,
        null,
        TransactionMessage.InvocationGateway.Outbound,
        {partyIdType: PartyIdType.Msisdn, partyId: '959420000111'},
        null,
        occurredAt,
        null,
        null,
        null,
        names.payerDisplayName ?? null,
        names.payerFirstName ?? null,
        names.payerMiddleName ?? null,
        names.payerLastName ?? null,
    );
}

describe('Audit transaction party names', () => {

    it('stores the payer display name from the parties request and leaves the payee empty', () => {
        const input = AuditTransactionMapper.toPartiesRequestInput(partiesRequest({
            payerDisplayName: '  Aung   Min  ',
            payerFirstName: 'Other',
            payerLastName: 'Name',
        }));

        assert.equal(input.payerName, 'Aung Min');
        assert.equal(input.payeeName, null);
    });

    it('joins payer first, middle and last names when the display name is missing', () => {
        const input = AuditTransactionMapper.toPartiesRequestInput(partiesRequest({
            payerFirstName: 'Aung',
            payerMiddleName: 'Kyaw',
            payerLastName: 'Min',
        }));

        assert.equal(input.payerName, 'Aung Kyaw Min');
        assert.equal(input.payeeName, null);
    });

    it('keeps a parties request valid when payer name fields are absent', () => {
        const input = AuditTransactionMapper.toPartiesRequestInput(partiesRequest());

        assert.equal(input.payerName, null);
        assert.equal(input.payeeName, null);
    });

    it('stores the payee name from a successful party lookup', () => {
        const input = AuditTransactionMapper.toPartiesResponseInput(
            new AuditPartiesResponseCommand.Input(
                'corr-1',
                'payerfsp',
                'payeefsp',
                PartyIdType.Msisdn,
                '959250000001',
                null,
                PartyIdType.Msisdn,
                '959420000111',
                null,
                TransactionMessage.InvocationGateway.Outbound,
                {
                    party: {
                        name: 'Merchant One',
                        personalInfo: {
                            complexName: {
                                firstName: 'Ignored',
                                lastName: 'Name',
                            },
                        },
                    },
                },
                occurredAt,
            ),
        );

        assert.equal(input.payerName, null);
        assert.equal(input.payeeName, 'Merchant One');
    });

    it('joins a payee complex name when the party lookup has no name', () => {
        const input = AuditTransactionMapper.toPartiesResponseInput(
            new AuditPartiesResponseCommand.Input(
                'corr-1',
                'payerfsp',
                'payeefsp',
                null,
                null,
                null,
                null,
                null,
                null,
                TransactionMessage.InvocationGateway.Connector,
                {
                    party: {
                        personalInfo: {
                            complexName: {
                                firstName: 'Su',
                                lastName: 'Su',
                            },
                        },
                    },
                },
                occurredAt,
            ),
        );

        assert.equal(input.payeeName, 'Su Su');
    });

    it('does not invent names when a party lookup fails', () => {
        const input = AuditTransactionMapper.toPartiesErrorInput(
            new AuditPartiesErrorCommand.Input(
                'corr-1',
                'payerfsp',
                'payeefsp',
                null,
                null,
                null,
                null,
                null,
                null,
                TransactionMessage.InvocationGateway.Outbound,
                {errorInformation: {errorCode: '3204'}},
                occurredAt,
            ),
        );

        assert.equal(input.payerName, undefined);
        assert.equal(input.payeeName, undefined);
    });

    it('fills missing names from a quote request', () => {
        const request = {
            quoteId: 'quote-1',
            transactionId: 'transfer-1',
            payer: {
                name: 'Payer One',
            },
            payee: {
                personalInfo: {
                    complexName: {
                        firstName: 'Payee',
                        lastName: 'Two',
                    },
                },
            },
            amount: {amount: '10', currency: 'USD'},
        } as unknown as QuotesPostRequest;

        const input = AuditTransactionMapper.toQuotesRequestInput(
            new AuditQuotesRequestCommand.Input(
                'corr-1',
                'payerfsp',
                'payeefsp',
                TransactionMessage.InvocationGateway.Outbound,
                request,
                occurredAt,
            ),
        );

        assert.equal(input.payerName, 'Payer One');
        assert.equal(input.payeeName, 'Payee Two');
    });

    it('leaves quote names empty when the attached parties have no usable name', () => {
        const request = {
            quoteId: 'quote-1',
            transactionId: 'transfer-1',
            payer: {partyIdInfo: {partyIdentifier: '1'}},
            payee: {name: '   '},
            amount: {amount: '10', currency: 'USD'},
        } as unknown as QuotesPostRequest;

        const input = AuditTransactionMapper.toQuotesErrorInput(
            new AuditQuotesErrorCommand.Input(
                'corr-1',
                'payerfsp',
                'payeefsp',
                TransactionMessage.InvocationGateway.Inbound,
                request,
                {errorInformation: {errorCode: '5000'}},
                occurredAt,
            ),
        );

        assert.equal(input.payerName, null);
        assert.equal(input.payeeName, null);
    });

    it('ignores a malformed party lookup response', () => {
        const input = AuditTransactionMapper.toPartiesResponseInput(
            new AuditPartiesResponseCommand.Input(
                'corr-1',
                'payerfsp',
                'payeefsp',
                null,
                null,
                null,
                null,
                null,
                null,
                TransactionMessage.InvocationGateway.Outbound,
                'not-a-party',
                occurredAt,
            ),
        );

        assert.equal(input.payeeName, null);
    });
});
