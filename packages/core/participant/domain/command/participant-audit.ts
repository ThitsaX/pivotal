// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAuditContext, isConfirmedRemoteRejection} from '@core/audit/activity';
import {
    CentralLedgerException,
    CentralLedgerFacade,
    CentralLedgerWrite,
    participantEndpointValue,
    PARTICIPANT_ENDPOINT_TYPES,
} from '@shared/central-ledger';

export function trackLedgerWrites(audit: ActivityAuditContext): CentralLedgerWrite {
    return async (submit) => {
        try {
            const result = await submit();
            audit.remoteEffectPossible = true;
            return result;
        } catch (error) {
            const status = error instanceof CentralLedgerException ? error.httpStatus : undefined;
            audit.externalErrorCode = status == null
                ? 'CENTRAL_LEDGER_COMMUNICATION_ERROR'
                : `CENTRAL_LEDGER_HTTP_${status}`;
            if (!isConfirmedRemoteRejection(status)) {
                audit.remoteEffectPossible = true;
            }
            throw error;
        }
    };
}

export async function readCurrencies(
    ledger: CentralLedgerFacade,
    fspId: string,
    relevantCurrencies: readonly string[],
): Promise<string[] | undefined> {
    try {
        const participant = await ledger.getParticipant(fspId);
        const currencies = participant.accounts?.flatMap(({ledgerAccountType, currency}) =>
            ledgerAccountType === 'POSITION' && currency != null && relevantCurrencies.includes(currency) ? [currency] : []);
        return currencies == null ? undefined : [...new Set(currencies)].sort();
    } catch (error) {
        return error instanceof CentralLedgerException && error.httpStatus === 404 ? [] : undefined;
    }
}

const callbackTypes = new Set<string>(PARTICIPANT_ENDPOINT_TYPES.map(({type}) => type));

export async function readCallbackEndpoints(
    ledger: CentralLedgerFacade,
    fspId: string,
): Promise<Record<string, string> | undefined> {
    try {
        const rows = await ledger.getParticipantEndpoints(fspId);
        if (!Array.isArray(rows)) {
            return undefined;
        }
        const endpoints: Record<string, string> = {};
        for (const row of rows) {
            if (row == null || typeof row.name !== 'string' || typeof row.value !== 'string') {
                return undefined;
            }
            if (callbackTypes.has(row.name)) {
                endpoints[row.name] = row.value;
            }
        }
        return endpoints;
    } catch (error) {
        return error instanceof CentralLedgerException && error.httpStatus === 404 ? {} : undefined;
    }
}

export function confirmedCallbackEndpoints(after: Record<string, string> | undefined, endpoint: string): boolean {
    return after != null && PARTICIPANT_ENDPOINT_TYPES.every(({type, path}) =>
        after[type] === participantEndpointValue(endpoint, path));
}
