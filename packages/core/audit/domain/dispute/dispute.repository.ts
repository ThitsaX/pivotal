// SPDX-License-Identifier: Apache-2.0
import {BadRequestException, Injectable, NotFoundException} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {EntityManager, Repository} from 'typeorm';
import {Transaction} from '../model/transaction.model';
import {PIVOTAL_DB_WRITE_CONNECTION_NAME} from '../repository/pivotal-connection-name';
import {
    decideDisputeAction,
    DISPUTE_WAIT_MS,
    DisputeAction,
    DisputeActionInput,
    DisputeActor,
    DisputeEvidence,
    disputeOptions,
    DisputeResolution,
    DisputeStatus,
    DisputeType,
} from './dispute-workflow';

interface EventInput {
    action: DisputeAction | 'automatic';
    fromStatus: DisputeStatus | null;
    toStatus: DisputeStatus | null;
    type: DisputeType | null;
    resolution: DisputeResolution | null;
    actor?: DisputeActor;
    note: string | null;
    createdAt: Date;
}

export interface EvidenceMetadata {
    id: string;
    name: string;
    contentType: string;
}

export interface DisputeEvent {
    actorName: string | null;
    id: string;
    action: DisputeAction | 'automatic' | 'migrated';
    fromStatus: DisputeStatus | null;
    toStatus: DisputeStatus | null;
    type: DisputeType | null;
    resolution: DisputeResolution | null;
    actorFspId: string | null;
    note: string | null;
    createdAt: Date;
}

@Injectable()
export class DisputeRepository {

    constructor(
        @InjectRepository(Transaction, PIVOTAL_DB_WRITE_CONNECTION_NAME)
        private readonly transactions: Repository<Transaction>,
    ) {}

    async get(transferId: string, actor: DisputeActor) {
        return this.transactions.manager.transaction(async (manager) => {
            const record = await this.getTransfer(manager, transferId, actor);
            const summary = {
                transferId: record.correlationId,
                transferCurrency: record.transferCurrency,
                transferAmount: record.transferAmount,
                payerFsp: record.payerFsp,
                payeeFsp: record.payeeFsp,
                payeeDispute: record.payeeDispute,
                payerDispute: record.payerDispute,
                status: record.disputeResolutionStatus,
                resolvedAt: record.disputeResolvedAt,
                resolution: record.disputeResolution,
                type: record.disputeType,
                version: record.disputeVersion,
                ...disputeOptions(record, actor),
            };
            if (record.disputeResolutionStatus == null) {
                return {...summary, history: [], comments: []};
            }
            // Only members of the recording organization can see the stored username.
            const events: DisputeEvent[] = await manager.query(
                `SELECT CAST(id AS CHAR) AS id, action, from_status AS fromStatus, to_status AS toStatus,
                        CASE WHEN actor_fsp_id <=> ? THEN actor_email END AS actorName,
                        dispute_type AS type, resolution, actor_fsp_id AS actorFspId, note,
                        created_at AS createdAt
                 FROM transaction_dispute_events WHERE transaction_id = ? ORDER BY transaction_dispute_events.id DESC`,
                [actor.fspId, record.id],
            );
            const files: Array<EvidenceMetadata & {eventId: string}> = await manager.query(
                `SELECT CAST(evidence.id AS CHAR) AS id, CAST(evidence.event_id AS CHAR) AS eventId,
                        evidence.name, evidence.content_type AS contentType
                 FROM transaction_dispute_events history
                 JOIN transaction_dispute_evidence evidence ON evidence.event_id = history.id
                 WHERE history.transaction_id = ? ORDER BY evidence.id`,
                [record.id],
            );
            const filesByEvent = new Map<string, EvidenceMetadata[]>();
            for (const {eventId, ...file} of files) {
                const attachments = filesByEvent.get(eventId) ?? [];
                attachments.push(file);
                filesByEvent.set(eventId, attachments);
            }

            const entries = events.map((event) => ({...event, evidence: filesByEvent.get(event.id) ?? []}));
            return {
                ...summary,
                history: entries.filter((event) => event.action !== DisputeAction.Comment),
                comments: entries.filter((event) => event.note && event.action !== 'automatic' && event.action !== 'migrated').reverse(),
            };
        });
    }

    async apply(transferId: string, actor: DisputeActor, input: DisputeActionInput, evidence: DisputeEvidence[]) {
        await this.applyBatch([{transferId, version: input.version}], actor, input, evidence);
    }

    async applyBatch(
        selection: Array<{transferId: string; version: number}>, actor: DisputeActor,
        input: DisputeActionInput, evidence: DisputeEvidence[], skipOwn = false,
    ) {
        // Consistent lock order avoids deadlocks between overlapping checker selections.
        return this.transactions.manager.transaction(async (manager) => {
            let skipped = 0;
            for (const {transferId, version} of [...selection].sort((a, b) => a.transferId.localeCompare(b.transferId))) {
                const record = await this.getTransfer(manager, transferId, actor, true);
                if (skipOwn && [DisputeAction.Approve, DisputeAction.Reject].includes(input.action)
                    && disputeOptions(record, actor).selfReview) {
                    skipped++;
                    continue;
                }
                await this.recordAction(manager, record, actor, {...input, version}, evidence);
            }
            if (skipped === selection.length) throw new BadRequestException('You cannot approve your own submissions');
            return {updated: selection.length - skipped, skipped};
        });
    }

    private async recordAction(
        manager: EntityManager, record: Transaction, actor: DisputeActor, input: DisputeActionInput, evidence: DisputeEvidence[],
    ) {
        const now = new Date();
        const decision = decideDisputeAction(record, actor, input, evidence, now);
        const {changes, note} = decision;
        const fromStatus = record.disputeResolutionStatus;

        if (input.action !== DisputeAction.Comment) {
            await manager.getRepository(Transaction).update(record.id, {
                ...changes,
                disputeWaitingAt: now,
                disputeResolvedAt: changes.disputeResolutionStatus === DisputeStatus.Resolved ? now : null,
                updatedAt: now,
            });
        }

        const eventId = await this.addEvent(manager, record.id, {
            action: input.action,
            fromStatus,
            toStatus: changes.disputeResolutionStatus,
            type: changes.disputeType,
            resolution: changes.disputeResolution ?? record.disputeResolution,
            actor,
            note,
            createdAt: now,
        });
        for (const file of evidence) {
            await manager.query(
                `INSERT INTO transaction_dispute_evidence (event_id, name, content_type, content)
                 VALUES (?, ?, ?, ?)`,
                [eventId, file.name, file.contentType, file.content],
            );
        }
    }

    async download(transferId: string, evidenceId: string, actor: DisputeActor): Promise<DisputeEvidence> {
        const record = await this.getTransfer(this.transactions.manager, transferId, actor);
        const [file]: DisputeEvidence[] = await this.transactions.query(
            `SELECT evidence.name, evidence.content_type AS contentType, evidence.content
             FROM transaction_dispute_evidence evidence
             JOIN transaction_dispute_events history ON history.id = evidence.event_id
             WHERE evidence.id = ? AND history.transaction_id = ?`,
            [evidenceId, record.id],
        );
        if (file == null) {
            throw new NotFoundException('Dispute evidence was not found.');
        }
        return file;
    }

    // Read only event metadata for the already-authorized page, never the evidence blobs.
    async queueDetails(rows: Record<string, unknown>[], actor: DisputeActor) {
        if (!rows.length) return [];
        const ids = rows.map((row) => row.correlationId);
        const events: Array<{
            transferId: string; action: string; actorFspId: string | null; actorName: string | null;
            own: number | string | null; createdAt: Date; toStatus: string; note: string | null;
            files: string;
        }> = await this.transactions.query(
            `SELECT t.correlation_id AS transferId, e.action, e.actor_fsp_id AS actorFspId,
                    CASE WHEN e.actor_fsp_id <=> ? THEN e.actor_email END AS actorName,
                    CAST(e.actor_id AS CHAR) = ? AS own, e.created_at AS createdAt, e.to_status AS toStatus, e.note,
                    (SELECT COUNT(*) FROM transaction_dispute_evidence f WHERE f.event_id = e.id) AS files
             FROM transactions t JOIN transaction_dispute_events e ON t.id = e.transaction_id
             WHERE t.correlation_id IN (?) AND (? IS NULL OR t.payer_fsp = ? OR t.payee_fsp = ?)
             ORDER BY e.id DESC`,
            [actor.fspId, actor.id, ids, actor.fspId, actor.fspId, actor.fspId],
        );
        const grouped = new Map<string, typeof events>();
        for (const event of events) {
            const group = grouped.get(event.transferId) ?? [];
            group.push(event);
            grouped.set(event.transferId, group);
        }
        const author = (event?: typeof events[number]) => event
            ? {actorFspId: event.actorFspId, actorName: event.actorName} : null;
        return rows.map((row) => {
            const group = grouped.get(String(row.correlationId)) ?? [];
            const history = group.filter((event) => event.action !== 'comment');
            const current = history[0];
            const submission = current?.action.startsWith('submit-') ? current : undefined;
            return {
                // A dispute viewer may not have access to transaction parties' account identifiers.
                correlationId: row.correlationId,
                payerFsp: row.payerFsp,
                payeeFsp: row.payeeFsp,
                transferAmount: row.transferAmount,
                transferCurrency: row.transferCurrency,
                transactionStartAt: row.transactionStartAt,
                version: row.version,
                disputeType: row.disputeType,
                disputeOwner: row.disputeOwner,
                disputeResolution: row.disputeResolution,
                disputeResolutionStatus: row.disputeResolutionStatus,
                payeeDispute: row.payeeDispute,
                payerDispute: row.payerDispute,
                disputeResolvedAt: row.disputeResolvedAt,
                reportedBy: history.find((event) => event.action === 'report')?.actorFspId ?? null,
                historyCount: history.length,
                commentCount: group.filter((event) => event.note && !['automatic', 'migrated'].includes(event.action)).length,
                submittedBy: author(submission),
                // MySQL can return the comparison as '0' or '1' with bigNumberStrings enabled.
                submittedByMe: submission?.own === 1 || submission?.own === '1',
                submittedAt: submission?.createdAt ?? null,
                evidenceCount: Number(submission?.files ?? 0),
                resolvedBy: current?.toStatus === DisputeStatus.Resolved ? author(current) : null,
                lastRejection: current?.action === 'reject' ? current.note : null,
            };
        });
    }

    async openPossibleDisputes(now: Date): Promise<number> {
        const cutoff = new Date(now.getTime() - DISPUTE_WAIT_MS);
        return this.transactions.manager.transaction('READ COMMITTED', async (manager) => {
            // The retry path updates these same rows. Lock the candidates before setting the
            // permanent flag so a recorded recovery and the system transition cannot interleave.
            const candidates: Array<{id: string}> = await manager.query(
                `SELECT CAST(id AS CHAR) AS id
                 FROM transactions
                 WHERE possible_dispute = TRUE AND payee_dispute = FALSE AND transfer_state = 'COMMITTED'
                   AND dispute_resolution_status IS NULL
                   AND COALESCE(patch_failed_at, patch_responded_at, transaction_started_at) <= ?
                   AND (patch_succeeded_at IS NULL
                        OR patch_succeeded_at < COALESCE(patch_failed_at, patch_responded_at, transaction_started_at))
                   AND (COALESCE(patch_last_requested_at, patch_requested_at) IS NULL
                        OR COALESCE(patch_last_requested_at, patch_requested_at) <= ?)
                   AND (transaction_completed_at IS NULL OR transaction_completed_at <= ?)
                 ORDER BY patch_failed_at LIMIT 200 FOR UPDATE SKIP LOCKED`,
                [cutoff, cutoff, cutoff],
            );
            for (const {id} of candidates) {
                await manager.getRepository(Transaction).update(id, {
                    payeeDispute: true,
                    disputeResolutionStatus: DisputeStatus.PendingResolution,
                    disputeType: DisputeType.Credit,
                    disputeVersion: 1,
                    disputeWaitingAt: now,
                    disputeResolvedAt: null,
                    updatedAt: now,
                });
                await this.addEvent(manager, id, {
                    action: 'automatic',
                    fromStatus: null,
                    toStatus: DisputeStatus.PendingResolution,
                    type: DisputeType.Credit,
                    resolution: null,
                    note: 'The payee PATCH failed and no successful retry was recorded during the retry window.',
                    createdAt: now,
                });
            }
            return candidates.length;
        });
    }

    private async getTransfer(manager: EntityManager, transferId: string, actor: DisputeActor, lock = false): Promise<Transaction> {
        const query = manager.getRepository(Transaction).createQueryBuilder('transfer')
            .select([
                'transfer.id', 'transfer.correlationId', 'transfer.transferAmount', 'transfer.transferCurrency', 'transfer.payerFsp', 'transfer.payeeFsp',
                'transfer.transferState', 'transfer.transactionCompletedAt', 'transfer.transfersRespondedAt',
                'transfer.error', 'transfer.possibleDispute', 'transfer.payeeDispute', 'transfer.payerDispute',
                'transfer.disputeResolutionStatus', 'transfer.disputeResolution', 'transfer.disputeType',
                'transfer.disputeVersion', 'transfer.disputeSubmittedBy', 'transfer.disputeResolvedAt',
                'transfer.disputeSubmittedFspId',
            ])
            .where('transfer.correlationId = :transferId', {transferId});
        if (actor.fspId != null) {
            query.andWhere('(transfer.payerFsp = :fspId OR transfer.payeeFsp = :fspId)', {fspId: actor.fspId});
        }
        if (lock) {
            query.setLock('pessimistic_write');
        }
        const record = await query.getOne();
        if (record == null || (actor.fspId != null && actor.fspId !== record.payerFsp && actor.fspId !== record.payeeFsp)) {
            throw new NotFoundException('Transaction was not found.');
        }
        return record;
    }

    private async addEvent(manager: EntityManager, transferId: string, event: EventInput): Promise<string> {
        const result = await manager.query(
            `INSERT INTO transaction_dispute_events
                 (transaction_id, action, from_status, to_status, dispute_type, resolution, actor_id, actor_email,
                  actor_fsp_id, actor_role, note, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [transferId, event.action, event.fromStatus, event.toStatus, event.type, event.resolution,
                event.actor?.id ?? null, event.actor?.email ?? null, event.actor?.fspId ?? null, event.actor?.role ?? null,
                event.note, event.createdAt],
        );
        return String(result.insertId);
    }
}
