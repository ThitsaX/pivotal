// SPDX-License-Identifier: Apache-2.0
export const DISPUTE_STATUS = {
    escalated: 'Escalated to Hub Operator',
    pendingResolution: 'Pending Dispute Resolution',
    resolutionApproval: 'Pending Resolution Approval',
    pendingDebitCancel: 'Pending Debit cancel',
    debitCancelApproval: 'Pending Debit cancel approval',
    resolved: 'Resolved',
} as const;

export const DISPUTE_TYPES = ['Failed_Credit_Posting', 'Failed_Debit_Operation'] as const;
export const DISPUTE_RESOLUTIONS = ['Manual_Credit_Posting', 'Credit_Already_Posted', 'Cancel_Debit', 'Manual_Debit_Posting'] as const;

export const DISPUTE_ACTION_LABELS = {
    report: 'Mark as dispute',
    assign: 'Confirm and assign',
    'submit-resolution': 'Resolve dispute',
    'submit-debit-cancel': 'Change Cancel Debit Status',
    approve: 'Approve submission',
    reject: 'Reject submission',
    comment: 'Add comment',
} as const;

export type DisputeStatus = typeof DISPUTE_STATUS[keyof typeof DISPUTE_STATUS];
export type DisputeAction = keyof typeof DISPUTE_ACTION_LABELS;
export type DisputeCaseOpening = DisputeAction | 'details' | 'review' | 'comments' | 'history';
export type DisputeType = typeof DISPUTE_TYPES[number];
export type DisputeResolution = typeof DISPUTE_RESOLUTIONS[number];

export interface DisputeOwner {
    fspId: string | null;
    role: 'Maker' | 'Checker';
}

export interface DisputeEvidence {
    id: string;
    name: string;
    contentType: string;
}

export interface DisputeAuthor {
    actorName: string | null;
    actorFspId: string | null;
}

export interface DisputeSelection {
    correlationId: string;
    payerFsp: string;
    payeeFsp: string;
    transferCurrency: string | null;
    transferAmount: number | null;
    version: number;
}

export function authorName(author: DisputeAuthor | null, name: (id: string) => string) {
    if (!author) return '—';
    return author.actorName ?? (author.actorFspId ? name(author.actorFspId) + ' User' : 'Hub Operator');
}

export interface DisputeEvent extends DisputeAuthor {
    id: string;
    action: DisputeAction | 'automatic' | 'migrated';
    fromStatus: DisputeStatus | null;
    toStatus: DisputeStatus | null;
    type: DisputeType | null;
    resolution: DisputeResolution | null;
    note: string | null;
    createdAt: string;
    evidence: DisputeEvidence[];
}

export interface DisputeCase {
    transferId: string;
    payerFsp: string;
    payeeFsp: string;
    payeeDispute: boolean;
    payerDispute: boolean;
    status: DisputeStatus | null;
    resolvedAt: string | null;
    resolution: DisputeResolution | null;
    type: DisputeType | null;
    version: number;
    actions: DisputeAction[];
    types: DisputeType[];
    resolutions: DisputeResolution[];
    availableAt: string | null;
    selfReview: boolean;
    owner: DisputeOwner | null;
    transferCurrency: string | null;
    transferAmount: number | null;
    history: DisputeEvent[];
    comments: DisputeEvent[];
}

export function disputeLabel(value: string | null | undefined): string {
    return value?.replace(/_/g, ' ') ?? '—';
}

export function ownerLabel(owner: DisputeOwner, status: DisputeStatus | null, participantName?: (id: string) => string): string {
    if (status === DISPUTE_STATUS.escalated) return 'Hub Operator';
    const name = owner.fspId == null ? 'Hub' : participantName?.(owner.fspId) ?? owner.fspId;
    return `${name} ${owner.role}`;
}

export function disputeBadge(status: string | null): string {
    if (status === DISPUTE_STATUS.resolved) {
        return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    }
    if (status === DISPUTE_STATUS.escalated || status?.includes('Approval') || status?.includes('approval')) {
        return 'border-amber-200 bg-amber-50 text-amber-900';
    }
    return 'border-blue-200 bg-blue-50 text-blue-800';
}

export function saveDisputeFile(blob: Blob, name: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
