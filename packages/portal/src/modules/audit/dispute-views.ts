// SPDX-License-Identifier: Apache-2.0
import {ref} from 'vue';
import {apiClient} from '../../api/client';
import {DISPUTE_STATUS as status, type DisputeStatus, type DisputeType} from './disputes';

export type DisputeViewId = 'all' | 'incoming-credit' | 'outgoing-credit' | 'outgoing-debit' | 'hub';

export interface DisputeTab {
    id: string;
    label: string;
    statuses?: readonly DisputeStatus[];
}

export interface DisputeView {
    id: DisputeViewId;
    title: string;
    side?: 'payer' | 'payee';
    type?: DisputeType;
    tabs: readonly DisputeTab[];
}

const resolved: DisputeTab = {id: 'resolved', label: 'Resolved', statuses: [status.resolved]};
const openStatuses = Object.values(status).filter((stage) => stage !== status.resolved);

const VIEWS: Record<DisputeViewId, DisputeView> = {
    all: {
        id: 'all',
        title: 'All Disputes',
        tabs: [
            {id: 'open', label: 'Open Disputes', statuses: openStatuses},
            resolved,
            {id: 'all', label: 'All Statuses'},
        ],
    },
    'incoming-credit': {
        id: 'incoming-credit',
        title: 'Incoming Credit Failures (Payee Dispute)',
        side: 'payee',
        type: 'Failed_Credit_Posting',
        tabs: [
            {id: 'possible', label: 'Possible Disputes', statuses: [status.pendingResolution]},
            {id: 'approval', label: 'Your DFSP Resolution Approval Pending', statuses: [status.resolutionApproval]},
            {
                id: 'escalated-other',
                label: 'Escalated to Other DFSP',
                statuses: [status.pendingDebitCancel, status.debitCancelApproval],
            },
            resolved,
        ],
    },
    'outgoing-credit': {
        id: 'outgoing-credit',
        title: 'Outgoing Credit Failures (Payee Dispute)',
        side: 'payer',
        type: 'Failed_Credit_Posting',
        tabs: [
            {
                id: 'counterparty-pending',
                label: 'Counterparty DFSP Resolution Pending',
                statuses: [status.pendingResolution, status.resolutionApproval],
            },
            {id: 'cancel-debit', label: 'Cancel Debit Requests', statuses: [status.pendingDebitCancel]},
            {id: 'cancel-approval', label: 'Cancel Debit Approval', statuses: [status.debitCancelApproval]},
            resolved,
        ],
    },
    'outgoing-debit': {
        id: 'outgoing-debit',
        title: 'Outgoing Debit Failures (Payer Dispute)',
        side: 'payer',
        type: 'Failed_Debit_Operation',
        tabs: [
            {id: 'own', label: 'Own Disputes', statuses: [status.pendingResolution]},
            {id: 'approval', label: 'Your DFSP Resolution Approval Pending', statuses: [status.resolutionApproval]},
            {id: 'reported', label: 'Reported to Hub Operator', statuses: [status.escalated]},
            resolved,
        ],
    },
    hub: {
        id: 'hub',
        title: 'Hub Operator View',
        tabs: [
            {
                id: 'pending',
                label: 'Pending Dispute Resolution',
                statuses: [status.pendingResolution, status.resolutionApproval, status.pendingDebitCancel, status.debitCancelApproval],
            },
            {id: 'escalated', label: 'Escalated to Hub Operator', statuses: [status.escalated]},
            resolved,
        ],
    },
};

export function disputeViewsFor(fspId: string | null | undefined): DisputeView[] {
    return fspId == null
        ? [VIEWS.all, VIEWS.hub]
        : [VIEWS.all, VIEWS['incoming-credit'], VIEWS['outgoing-credit'], VIEWS['outgoing-debit']];
}

export function resolveDisputeView(fspId: string | null | undefined, view: unknown): DisputeView {
    return disputeViewsFor(fspId).find((item) => item.id === view) ?? VIEWS.all;
}

export const pendingBadges = ref<Record<string, number>>({});
let generation = 0;

export async function refreshPendingBadges(fspId: string | null) {
    const request = ++generation;
    const next: Record<string, number> = {};
    await Promise.all(disputeViewsFor(fspId).filter((view) => view.id !== 'all').map(async (view) => {
        const query = new URLSearchParams();
        if (view.side) query.set('participantSide', view.side);
        if (view.type) query.set('disputeType', view.type);
        if (view.type === 'Failed_Credit_Posting') query.set('payeeDispute', 'true');
        const waiting = view.id === 'incoming-credit' || view.id === 'outgoing-debit'
            ? [status.pendingResolution, status.resolutionApproval]
            : view.id === 'outgoing-credit' ? [status.pendingDebitCancel, status.debitCancelApproval] : openStatuses;
        query.set('statuses', waiting.join(','));
        try {
            const counts = await apiClient.get<Array<{count: number}>>('/audit/disputes/status-counts?' + query);
            next[view.id] = counts.reduce((sum, item) => sum + item.count, 0);
        } catch {
            // A temporary count failure must not hide navigation.
        }
    }));
    if (request === generation) pendingBadges.value = next;
}
