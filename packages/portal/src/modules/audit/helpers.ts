// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import type {
    CriteriaSection,
    FilterField,
    ViewDefinition,
    ViewKey,
    ViewState,
} from './types';

export const DATE_COLUMN_KEYS = new Set(['transactionStartAt', 'transactionCompletedAt']);
export const DESKTOP_BREAKPOINT = 1024;
export const PAGE_SIZE_OPTIONS = [50, 100, 200] as const;

export const buildInitialState = (viewDefinitions: ViewDefinition[]): Record<ViewKey, ViewState> => {
    const entries = viewDefinitions.map((view: ViewDefinition): [ViewKey, ViewState] => {
        const criteria = Object.fromEntries(
            view.criteriaFields.map((field: FilterField): [string, string] => [field.key, '']),
        );

        return [
            view.key,
            {
                criteria,
                size: 20,
                orderColumn: view.orderColumns[0]?.value ?? 'createdAt',
                orderDirection: 'DESC',
            },
        ];
    });

    return Object.fromEntries(entries) as Record<ViewKey, ViewState>;
};

export const getCriteriaSections = (fields: FilterField[]): CriteriaSection[] => {
    const sectionMap = new Map<string, CriteriaSection>([
        ['status', {key: 'status', title: 'Status', fields: []}],
        ['participant', {key: 'participant', title: 'Participant', fields: []}],
        ['transaction', {key: 'transaction', title: 'Transaction', fields: []}],
        ['parties', {key: 'parties', title: 'Parties', fields: []}],
        ['transactionPeriod', {key: 'transactionPeriod', title: 'Transaction Period', fields: []}],
    ]);

    for (const field of fields) {
        if (
            field.key === 'payerFsp'
            || field.key === 'payeeFsp'
            || field.key === 'dfspDirection'
            || field.key === 'counterpartyFsp'
        ) {
            sectionMap.get('participant')?.fields.push(field);
            continue;
        }

        if (
            field.key === 'transferId'
            || field.key === 'payerHomeTransactionId'
            || field.key === 'payeeHomeTransactionId'
            || field.key === 'flow'
            || field.key === 'transferType'
            || field.key === 'subScenario'
        ) {
            sectionMap.get('transaction')?.fields.push(field);
            continue;
        }

        if (field.key.startsWith('transactionStartAt') || field.key.startsWith('transactionCompletedAt')) {
            sectionMap.get('transactionPeriod')?.fields.push(field);
            continue;
        }

        if (field.key === 'error' || field.key.toLowerCase().includes('dispute')) {
            sectionMap.get('status')?.fields.push(field);
            continue;
        }

        sectionMap.get('parties')?.fields.push(field);
    }

    return Array.from(sectionMap.values()).filter((section: CriteriaSection): boolean => section.fields.length > 0);
};
