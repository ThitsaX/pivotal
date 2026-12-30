// SPDX-License-Identifier: Apache-2.0
import {BadRequestException, ConflictException, ForbiddenException} from '@nestjs/common';
import {TransferState} from '@shared/fspiop';
import type {Transaction} from '../model/transaction.model';

export enum DisputeStatus {
    Escalated = 'Escalated to Hub Operator',
    PendingResolution = 'Pending Dispute Resolution',
    ResolutionApproval = 'Pending Resolution Approval',
    PendingDebitCancel = 'Pending Debit cancel',
    DebitCancelApproval = 'Pending Debit cancel approval',
    Resolved = 'Resolved',
}

export enum DisputeType {
    Credit = 'Failed_Credit_Posting',
    Debit = 'Failed_Debit_Operation',
}

export enum DisputeResolution {
    ManualCredit = 'Manual_Credit_Posting',
    CreditPosted = 'Credit_Already_Posted',
    CancelDebit = 'Cancel_Debit',
    ManualDebit = 'Manual_Debit_Posting',
}

export enum DisputeAction {
    Report = 'report',
    Assign = 'assign',
    SubmitResolution = 'submit-resolution',
    SubmitDebitCancel = 'submit-debit-cancel',
    Approve = 'approve',
    Reject = 'reject',
    Comment = 'comment',
}

export const DISPUTE_WAIT_MS = 5 * 60_000;

export interface DisputeActor {
    id: string;
    fspId: string | null;
    role: string;
    email?: string;
    maker: boolean;
    checker: boolean;
    // Internal fixture actors can use the two legacy capabilities. HTTP actors always have grants.
    grants?: readonly string[];
}

export interface DisputeActionInput {
    action: DisputeAction;
    version: number;
    type?: DisputeType;
    resolution?: DisputeResolution;
    note?: string;
}

export interface DisputeEvidence {
    name: string;
    contentType: string;
    content: Buffer;
}

type CaseState = Pick<Transaction,
    | 'payerFsp' | 'payeeFsp' | 'transactionCompletedAt' | 'transferState' | 'transfersRespondedAt'
    | 'error' | 'possibleDispute' | 'payeeDispute' | 'payerDispute' | 'disputeResolutionStatus'
    | 'disputeResolution' | 'disputeType' | 'disputeSubmittedBy' | 'disputeSubmittedFspId' | 'disputeVersion'
>;

interface Stage {
    owner: 'hub' | 'payer' | 'payee' | 'assignee';
    action: DisputeAction.Assign | DisputeAction.SubmitResolution | DisputeAction.SubmitDebitCancel
        | DisputeAction.Approve;
}

const STAGES: Record<Exclude<DisputeStatus, DisputeStatus.Resolved>, Stage> = {
    [DisputeStatus.Escalated]: {owner: 'hub', action: DisputeAction.Assign},
    [DisputeStatus.PendingResolution]: {owner: 'assignee', action: DisputeAction.SubmitResolution},
    [DisputeStatus.ResolutionApproval]: {owner: 'assignee', action: DisputeAction.Approve},
    [DisputeStatus.PendingDebitCancel]: {owner: 'payer', action: DisputeAction.SubmitDebitCancel},
    [DisputeStatus.DebitCancelApproval]: {owner: 'payer', action: DisputeAction.Approve},
};

const ROLLBACK = {
    [DisputeStatus.ResolutionApproval]: DisputeStatus.PendingResolution,
    [DisputeStatus.DebitCancelApproval]: DisputeStatus.PendingDebitCancel,
} as const;

function allowedTypes(record: CaseState): DisputeType[] {
    if (record.transferState === TransferState.Committed) {
        return [DisputeType.Credit, DisputeType.Debit];
    }
    if (record.transferState === TransferState.Aborted
        || (record.transferState === null && record.error && record.transfersRespondedAt !== null)) {
        return [DisputeType.Debit];
    }
    return [];
}

export function disputeStageOwner(record: Pick<CaseState, 'payerFsp' | 'payeeFsp' | 'disputeType' | 'disputeResolutionStatus'>) {
    const status = record.disputeResolutionStatus;
    if (status == null || status === DisputeStatus.Resolved) {
        return null;
    }
    const stage = STAGES[status];
    const owner = stage.owner === 'assignee'
        ? (record.disputeType === DisputeType.Debit ? 'payer' : 'payee')
        : stage.owner;

    return {
        fspId: owner === 'hub' ? null : owner === 'payer' ? record.payerFsp : record.payeeFsp,
        role: stage.action === DisputeAction.Approve ? 'Checker' : 'Maker',
    };
}

export function disputeOptions(record: CaseState, actor: DisputeActor) {
    const status = record.disputeResolutionStatus;
    const actions: DisputeAction[] = [];
    const types = allowedTypes(record);
    const resolutions = record.disputeType === DisputeType.Debit
        ? [record.transferState === TransferState.Committed ? DisputeResolution.ManualDebit : DisputeResolution.CancelDebit]
        : [DisputeResolution.ManualCredit, DisputeResolution.CreditPosted, DisputeResolution.CancelDebit];
    const owner = disputeStageOwner(record);
    const grants = actor.grants;
    const canView = grants?.includes(actor.fspId == null ? 'dispute.hub.view' : 'dispute.view') ?? true;
    const operation = status === DisputeStatus.PendingDebitCancel || status === DisputeStatus.DebitCancelApproval
            ? 'cancelDebit' : 'resolve';
    const canSubmit = grants?.includes(`dispute.${operation}.submit`) ?? actor.maker;
    const canApprove = grants?.includes(`dispute.${operation}.approve`) ?? actor.checker;
    const selfReview = owner?.role === 'Checker' && owner.fspId === actor.fspId
        && record.disputeSubmittedBy === actor.id;
    const availableAt = record.transactionCompletedAt == null
        ? null : new Date(record.transactionCompletedAt.getTime() + DISPUTE_WAIT_MS);

    if (!canView) return {actions, types, resolutions, availableAt, selfReview: false, owner};
    if (status == null && !record.possibleDispute && !record.payeeDispute && !record.payerDispute
        && actor.maker && actor.fspId != null && types.length > 0 && availableAt != null) {
        actions.push(DisputeAction.Report);
    }
    if (status != null) {
        actions.push(DisputeAction.Comment);
    }
    if (status != null && status !== DisputeStatus.Resolved && owner?.fspId === actor.fspId) {
        const next = STAGES[status].action;
        if (next === DisputeAction.Approve) {
            if (canApprove && !selfReview && record.disputeSubmittedBy != null && record.disputeSubmittedFspId === actor.fspId) {
                actions.push(DisputeAction.Approve, DisputeAction.Reject);
            }
        } else if (next === DisputeAction.Assign ? actor.maker && types.length > 0 : canSubmit) {
            actions.push(next);
        }
    }

    return {actions, types, resolutions, availableAt, selfReview, owner};
}

export function decideDisputeAction(
    record: CaseState,
    actor: DisputeActor,
    input: DisputeActionInput,
    evidence: readonly DisputeEvidence[],
    now: Date,
) {
    const {action} = input;
    const options = disputeOptions(record, actor);
    if (action !== DisputeAction.Comment && input.version !== record.disputeVersion) {
        throw new ConflictException('The dispute has changed. Refresh it before submitting.');
    }
    if (!options.actions.includes(action)) {
        throw new ForbiddenException(options.selfReview && (action === DisputeAction.Approve || action === DisputeAction.Reject)
            ? 'A maker cannot review their own submission.'
            : 'This action is unavailable for your role, participant, or the current dispute status.');
    }
    if (action === DisputeAction.Report && options.availableAt != null && now < options.availableAt) {
        throw new ConflictException({
            code: 'DISPUTE_RETRY_IN_PROGRESS',
            message: 'Please try again in a moment. Transfers can be reported five minutes after they finish.',
        });
    }

    const note = input.note?.trim() || null;
    if (action !== DisputeAction.Approve && note == null) {
        throw new BadRequestException(action === DisputeAction.Reject ? 'Enter a rejection reason.' : 'Enter a note.');
    }
    if ((input.note?.length ?? 0) > 500) throw new BadRequestException('Use at most 500 characters.');
    if (evidence.length > (action === DisputeAction.Comment ? 1 : 5)
        || evidence.some((file) => !['image/png', 'image/jpeg', 'application/pdf'].includes(file.contentType)
            || file.content.length === 0 || file.content.length > 5 * 1024 * 1024)) {
        throw new BadRequestException('Invalid evidence type, size or file count.');
    }
    const makerAction = action === DisputeAction.Report || action === DisputeAction.Assign
        || action === DisputeAction.SubmitResolution || action === DisputeAction.SubmitDebitCancel;
    if (makerAction && evidence.length === 0) {
        throw new BadRequestException('Attach supporting evidence.');
    }
    if (action === DisputeAction.SubmitDebitCancel && evidence.some((file) => file.contentType === 'application/pdf')) {
        throw new BadRequestException('Refund proof must contain only PNG or JPG images.');
    }

    const previous = record.disputeResolutionStatus;
    let status = previous;
    let type = record.disputeType;
    let resolution = record.disputeResolution;
    let submittedBy = record.disputeSubmittedBy;
    let submittedFspId = record.disputeSubmittedFspId;
    let payeeDispute = record.payeeDispute;
    let payerDispute = record.payerDispute;

    switch (action) {
        case DisputeAction.Report:
        case DisputeAction.Assign:
            if (input.type == null || !options.types.includes(input.type)) {
                throw new BadRequestException('Choose a dispute type available for this transfer.');
            }
            type = input.type;
            status = DisputeStatus.Escalated;
            if (action === DisputeAction.Assign) {
                payeeDispute ||= type === DisputeType.Credit;
                payerDispute ||= type === DisputeType.Debit;
                status = DisputeStatus.PendingResolution;
            }
            break;
        case DisputeAction.SubmitResolution:
            if (input.resolution == null || !options.resolutions.includes(input.resolution)) {
                throw new BadRequestException('Choose a resolution available for this dispute.');
            }
            resolution = input.resolution;
            submittedBy = actor.id;
            submittedFspId = actor.fspId;
            status = DisputeStatus.ResolutionApproval;
            break;
        case DisputeAction.SubmitDebitCancel:
            submittedBy = actor.id;
            submittedFspId = actor.fspId;
            status = DisputeStatus.DebitCancelApproval;
            break;
        case DisputeAction.Approve:
            submittedBy = null;
            submittedFspId = null;
            if (previous === DisputeStatus.ResolutionApproval
                && type === DisputeType.Credit && resolution === DisputeResolution.CancelDebit) {
                status = DisputeStatus.PendingDebitCancel;
            } else {
                status = DisputeStatus.Resolved;
            }
            break;
        case DisputeAction.Reject:
            status = ROLLBACK[previous as keyof typeof ROLLBACK];
            submittedBy = null;
            submittedFspId = null;
            if (previous === DisputeStatus.ResolutionApproval) {
                resolution = null;
            }
            break;
        case DisputeAction.Comment:
            break;
    }

    return {
        note,
        changes: {
            disputeResolutionStatus: status,
            disputeType: type,
            disputeResolution: resolution,
            disputeSubmittedBy: submittedBy,
            disputeSubmittedFspId: submittedFspId,
            payeeDispute,
            payerDispute,
            disputeVersion: record.disputeVersion + 1,
        },
    };
}
