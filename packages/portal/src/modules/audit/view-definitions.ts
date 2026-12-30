// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import type {ViewDefinition, ViewKey, SelectOption} from './types';
import {DISPUTE_RESOLUTIONS, DISPUTE_STATUS, disputeLabel} from './disputes';
import {TransactionScenario} from '../../../../shared/fspiop/dto/transaction-scenario';

const BOOL_OPTIONS: SelectOption[] = [
    {label: '(Any)', value: ''},
    {label: 'True', value: 'true'},
    {label: 'False', value: 'false'},
];

const FSP_OPTIONS: SelectOption[] = [
    {label: '(Any)', value: ''},
];

const PARTY_ID_TYPE_OPTIONS: SelectOption[] = [
    {label: '(Any)', value: ''},
    {label: 'MSISDN', value: 'MSISDN'},
    {label: 'EMAIL', value: 'EMAIL'},
    {label: 'PERSONAL_ID', value: 'PERSONAL_ID'},
    {label: 'BUSINESS', value: 'BUSINESS'},
    {label: 'DEVICE', value: 'DEVICE'},
    {label: 'ACCOUNT_ID', value: 'ACCOUNT_ID'},
    {label: 'IBAN', value: 'IBAN'},
    {label: 'ALIAS', value: 'ALIAS'},
];

const TRANSACTION_SCENARIO_OPTIONS: SelectOption[] = [
    {label: '(Any)', value: ''},
    ...Object.values(TransactionScenario).map((scenario: TransactionScenario): SelectOption => ({
        label: scenario,
        value: scenario,
    })),
];

const FLOW_OPTIONS: SelectOption[] = [
    {label: '(Any)', value: ''},
    {label: 'Parties', value: '1'},
    {label: 'Quotes', value: '2'},
    {label: 'Transfers', value: '3'},
];

export const VIEW_DEFINITIONS: ViewDefinition[] = [
    {
        key: 'hub-add-currency',
        title: 'Add Currency',
        subtitle: 'Provision Hub settlement and reconciliation accounts plus the deferred net settlement model for a currency.',
        endpoint: '/hub/currency',
        criteriaFields: [],
        orderColumns: [],
        columns: [],
        primaryKey: 'id',
    },
    {
        key: 'hub-list-participants',
        title: 'List Participants',
        subtitle: 'Review the participants currently registered in central ledger, including their status and currencies.',
        endpoint: '/participant/list',
        criteriaFields: [],
        orderColumns: [],
        columns: [],
        primaryKey: 'name',
    },
    {
        key: 'hub-add-signing-keys',
        title: 'Hub JWS Public Key',
        subtitle: 'Register the Hub\'s JWS public key. Pivotal uses it to verify messages the Hub signs.',
        endpoint: '/hub/signing-keys',
        criteriaFields: [],
        orderColumns: [],
        columns: [],
        primaryKey: 'id',
    },
    {
        key: 'participant-onboarding',
        title: 'Onboard FSP',
        subtitle: 'Provision a new FSP with its endpoint, access public key, and supported currencies.',
        endpoint: '/participant/onboard',
        criteriaFields: [],
        orderColumns: [],
        columns: [],
        primaryKey: 'id',
    },
    {
        key: 'participant-add-new-currency',
        title: 'Add Currency',
        subtitle: 'Enable one or more additional currencies for an existing participant.',
        endpoint: '/participant/currency',
        criteriaFields: [],
        orderColumns: [],
        columns: [],
        primaryKey: 'id',
    },
    {
        key: 'participant-register-endpoint',
        title: 'Register Endpoint',
        subtitle: 'Register or replace the callback endpoint configuration for an existing participant.',
        endpoint: '/participant/endpoint',
        criteriaFields: [],
        orderColumns: [],
        columns: [],
        primaryKey: 'id',
    },
    {
        key: 'participant-add-signing-keys',
        title: 'JWS Policy',
        subtitle: 'Turn FSPIOP signing on or off for a participant, and set how strictly their '
            + 'inbound signatures are checked.',
        endpoint: '/participant/jws-policy',
        criteriaFields: [],
        orderColumns: [],
        columns: [],
        primaryKey: 'id',
    },
    {
        key: 'participant-certificates',
        title: 'Certificates',
        subtitle: 'Sign a DFSP certificate request and manage the certificates it holds.',
        endpoint: '/participant/certificates',
        criteriaFields: [],
        orderColumns: [],
        columns: [],
        primaryKey: 'id',
    },
    {
        key: 'transactions',
        title: 'Find Transactions',
        subtitle: 'Search audited transactions across parties, quotes, and transfers from one place.',
        endpoint: '/audit/transactions',
        criteriaFields: [
            {key: 'payerFsp', label: 'Payer FSP', type: 'select', options: FSP_OPTIONS},
            {key: 'payeeFsp', label: 'Payee FSP', type: 'select', options: FSP_OPTIONS},
            {key: 'payerIdType', label: 'Payer ID Type', type: 'select', options: PARTY_ID_TYPE_OPTIONS},
            {key: 'payerId', label: 'Payer ID', type: 'text', placeholder: '(Any)'},
            {key: 'payerSubId', label: 'Payer Sub ID', type: 'text', placeholder: '(Any)'},
            {key: 'payeeIdType', label: 'Payee ID Type', type: 'select', options: PARTY_ID_TYPE_OPTIONS},
            {key: 'payeeId', label: 'Payee ID', type: 'text', placeholder: '(Any)'},
            {key: 'payeeSubId', label: 'Payee Sub ID', type: 'text', placeholder: '(Any)'},
            {key: 'transferId', label: 'Transfer ID', type: 'text', placeholder: '(Any)'},
            {key: 'payerHomeTransactionId', label: 'Payer Home Transaction ID', type: 'text', placeholder: '(Any)'},
            {key: 'payeeHomeTransactionId', label: 'Payee Home Transaction ID', type: 'text', placeholder: '(Any)'},
            {key: 'flow', label: 'Flow', type: 'select', options: FLOW_OPTIONS},
            {key: 'transferType', label: 'Transaction Type', type: 'select', options: TRANSACTION_SCENARIO_OPTIONS},
            {key: 'subScenario', label: 'Sub Scenario', type: 'text', placeholder: '(Any)'},
            {key: 'error', label: 'Has Error', type: 'select', options: BOOL_OPTIONS},
            {key: 'payeeDispute', label: 'Payee Dispute', type: 'select', options: BOOL_OPTIONS},
            {key: 'payerDispute', label: 'Payer Dispute', type: 'select', options: BOOL_OPTIONS},
            {key: 'disputeResolutionStatus', label: 'Dispute Resolution Status', type: 'select', options: [
                {label: '(Any)', value: ''},
                ...Object.values(DISPUTE_STATUS).map((value) => ({label: value, value})),
            ]},
            {key: 'disputeResolution', label: 'Dispute Resolution', type: 'select', options: [
                {label: '(Any)', value: ''},
                ...DISPUTE_RESOLUTIONS.map((value) => ({label: disputeLabel(value), value})),
            ]},
            {key: 'transactionStartAtStart', label: 'Transaction Start (Start)', type: 'datetime'},
            {key: 'transactionStartAtEnd', label: 'Transaction Start (End)', type: 'datetime'},
        ],
        orderColumns: [
            {label: 'Transaction Start', value: 'transactionStartAt'},
            {label: 'Transaction Completed', value: 'transactionCompletedAt'},
            {label: 'Transfer ID', value: 'correlationId'},
        ],
        columns: [
            {key: 'correlationId', label: 'Transfer ID'},
            {key: 'payer', label: 'Payer'},
            {key: 'payee', label: 'Payee'},
            {key: 'transferType', label: 'Scenario'},
            {key: 'amount', label: 'Amount'},
            {key: 'transactionStartAt', label: 'Date/Time'},
            {key: 'status', label: 'Status'},
            {key: 'details', label: 'Details'},
        ],
        primaryKey: 'correlationId',
    },
];

export const VIEW_BY_KEY = Object.fromEntries(
    VIEW_DEFINITIONS.map((view: ViewDefinition): [ViewKey, ViewDefinition] => [view.key, view]),
) as Record<ViewKey, ViewDefinition>;
