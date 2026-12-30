import * as assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {after, before, describe, it} from 'node:test';
import {Connection, createConnection} from 'mysql2/promise';
import {DataSource} from 'typeorm';
import {
    DISPUTE_WAIT_MS, DisputeAction as Action, DisputeActionInput, DisputeActor, DisputeEvidence,
    DisputeRepository, DisputeResolution as Resolution, DisputeStatus as Status, DisputeType as Type,
    FindTransactionsQuery, Transaction, TransactionRepository,
} from '../../../../../packages/core/audit/domain';
import {Currency, TransferState} from '../../../../../packages/shared/fspiop';

const mysqlUrl = process.env.AUDIT_TEST_MYSQL_URL;
const mysqlSocket = process.env.AUDIT_TEST_MYSQL_SOCKET;

const actor = (id: string, fspId: string | null, maker: boolean, checker: boolean): DisputeActor => ({
    id, fspId, maker, checker, role: maker ? 'MAKER' : 'CHECKER', email: `actor-${id}@test.invalid`,
});
const payeeMaker = actor('1001', 'payee', true, true);
const payeeChecker = actor('1002', 'payee', false, true);
const payerMaker = actor('1003', 'payer', true, false);
const payerChecker = actor('1004', 'payer', false, true);
const hubMaker = actor('1005', null, true, true);
const outsider = actor('1007', 'other-dfsp', true, true);
const image = {name: 'proof.png', contentType: 'image/png', content: Buffer.from('test-image')};
const document = {name: 'posting.pdf', contentType: 'application/pdf', content: Buffer.from('test-document')};

describe('Dispute management database workflow', {skip: !mysqlUrl && !mysqlSocket}, () => {
    const database = `disputes_test_${randomUUID().replace(/-/g, '')}`;
    const connectionOptions = {timezone: 'Z', supportBigNumbers: true, bigNumberStrings: true};
    let connection: Connection;
    let source: DataSource;
    let disputes: DisputeRepository;
    let transfers: TransactionRepository;
    let schemaCreated = false;

    before(async () => {
        connection = await createConnection({
            ...connectionOptions,
            ...(mysqlUrl ? {uri: mysqlUrl} : {socketPath: mysqlSocket, user: 'root'}),
            multipleStatements: true,
        });
        await connection.query(`CREATE DATABASE \`${database}\``);
        schemaCreated = true;
        await connection.query(`USE \`${database}\``);
        const migrate = async (file: string) => connection.query(await readFile(
            join(__dirname, '../../../../../packages/core/audit/domain/sql', file), 'utf8',
        ));
        for (const file of [
            'V1_0__create_audit_tables.sql',
            'V1_1__add_keyset_indexes.sql',
            'V1_4__add_transaction_export_amount_fields.sql',
            'V1_5__add_home_transaction_id_fields.sql',
            'V1_8__add_amount_type_to_transactions.sql',
            'V1_9__add_dispute_resolved_at_to_transactions.sql',
            'V1_10__generate_transaction_ids_in_database.sql',
            'V1_11__add_transaction_party_names.sql',
        ]) {
            await migrate(file);
        }
        await connection.query(`INSERT INTO transactions (
            correlation_id, payer_fsp, payee_fsp, transaction_started_at, created_at, updated_at, possible_dispute
        ) VALUES ('legacy', 'payer', 'payee', UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP(), TRUE)`);
        await migrate('V1_12__add_transaction_dispute_management.sql');

        await migrate('V1_13__dispute_queue_dates.sql');

        source = await new DataSource({
            ...connectionOptions,
            ...(mysqlUrl ? {url: mysqlUrl} : {socketPath: mysqlSocket, username: 'root'}),
            type: 'mysql',
            database,
            entities: [Transaction],
        }).initialize();
        const repo = source.getRepository(Transaction);
        disputes = new DisputeRepository(repo);
        transfers = new TransactionRepository(repo, repo);
    });

    after(async () => {
        if (source?.isInitialized) await source.destroy();
        if (connection) {
            try {
                if (schemaCreated) await connection.query(`DROP DATABASE \`${database}\``);
            } finally {
                await connection.end();
            }
        }
    });

    async function transfer(
        correlationId: string,
        transferState = TransferState.Committed,
        finishedAt = new Date(Date.now() - 20 * 60_000),
    ) {
        const input = {
            correlationId, payerFsp: 'payer', payeeFsp: 'payee', transactionStartedAt: finishedAt,
            transactionCompletedAt: finishedAt, transferState, transferAmount: 199.75, payerFee: 1.25, payeeFee: 0.75,
            transferCurrency: Currency.Lrd, error: transferState === TransferState.Aborted,
        };
        await transfers.upsert(input);
        return input;
    }

    async function act(
        id: string, user: DisputeActor, action: Action,
        fields: Omit<Partial<DisputeActionInput>, 'action'> = {}, evidence: DisputeEvidence[] = [],
    ) {
        const current = await disputes.get(id, user);
        await disputes.apply(id, user, {action, version: current.version, note: 'Recorded action', ...fields}, evidence);
        return disputes.get(id, user);
    }

    async function reportAndAssign(id: string, type: Type) {
        const report = await act(id, payerMaker, Action.Report, {type}, [document]);
        assert.equal(report.status, Status.Escalated);
        assert.equal(report.payeeDispute, false);
        assert.equal(report.payerDispute, false);
        const review = await disputes.get(id, hubMaker);
        assert.equal(review.type, type);
        assert.ok(review.types.includes(type));
        assert.ok(review.actions.includes(Action.Assign));
        const assigned = await act(id, hubMaker, Action.Assign, {type: review.type}, [document]);
        assert.equal(assigned.status, Status.PendingResolution);
        assert.equal(assigned.payeeDispute, type === Type.Credit);
        assert.equal(assigned.payerDispute, type === Type.Debit);
        return assigned;
    }

    it('preserves legacy flags and opens a possible dispute after the retry window', async () => {
        const legacy = await disputes.get('legacy', payeeMaker);
        assert.equal(legacy.payeeDispute, true);
        assert.equal(legacy.status, null);

        const failedAt = new Date(Date.now() - 8 * 60_000);
        const failed = {
            ...await transfer('automatic'),
            possibleDispute: true, patchFailedAt: failedAt, patchRespondedAt: failedAt, error: true,
        };
        const recovered = {...await transfer('recovered'), possibleDispute: true, patchFailedAt: failedAt};
        const retry = await transfer('retry-in-flight');
        await transfers.upsert(failed);
        await transfers.upsert(recovered);
        await transfers.resolveDispute('recovered', new Date(failedAt.getTime() + 1_000));
        await transfers.upsert(recovered);

        const insideWindow = new Date(failedAt.getTime() + DISPUTE_WAIT_MS - 1);
        const afterWindow = new Date(failedAt.getTime() + DISPUTE_WAIT_MS);
        await transfers.upsert({...retry, patchRequestedAt: new Date(failedAt.getTime() - 1_000)});
        await transfers.upsert({...retry, possibleDispute: true, patchFailedAt: failedAt});
        await transfers.upsert({...retry, patchRequestedAt: insideWindow});
        const provisional = await disputes.get('automatic', payeeMaker);
        assert.equal(provisional.payeeDispute, false);
        assert.equal(provisional.actions.includes(Action.Report), false);
        assert.equal(await disputes.openPossibleDisputes(insideWindow), 0);
        assert.equal(await disputes.openPossibleDisputes(afterWindow), 1);
        assert.equal((await disputes.get('retry-in-flight', payeeMaker)).status, null);
        await transfers.upsert({...retry, patchSucceededAt: afterWindow});
        assert.equal(await disputes.openPossibleDisputes(afterWindow), 0);
        assert.equal(await disputes.openPossibleDisputes(new Date(afterWindow.getTime() + DISPUTE_WAIT_MS)), 0);
        assert.equal((await disputes.get('recovered', payerMaker)).status, null);
        assert.equal((await disputes.get('legacy', payeeMaker)).status, null);
        await transfers.resolveDispute('automatic', new Date());
        const dispute = await disputes.get('automatic', payeeMaker);
        assert.equal(dispute.status, Status.PendingResolution);
        assert.equal(dispute.payeeDispute, true);
        assert.equal(dispute.history[0].action, 'automatic');
        await act('automatic', payeeMaker, Action.SubmitResolution, {resolution: Resolution.ManualCredit}, [document]);
        const credited = await act('automatic', payeeChecker, Action.Approve);
        assert.equal(credited.status, Status.Resolved);
        assert.equal(credited.payeeDispute, true);
    });

    it('applies maker/checker rules, records evidence and rejects stale decisions', async () => {
        const id = 'review';
        await transfer(id);
        await reportAndAssign(id, Type.Credit);
        await transfer('another-transfer');
        await assert.rejects(disputes.get(id, outsider), {status: 404});
        await assert.rejects(act(id, payeeMaker, Action.SubmitResolution, {resolution: Resolution.ManualCredit}), {status: 400});
        const submitted = await act(id, payeeMaker, Action.SubmitResolution, {resolution: Resolution.ManualCredit}, [document]);
        assert.equal(submitted.status, Status.ResolutionApproval);
        assert.equal(submitted.history[0].actorFspId, payeeMaker.fspId);
        assert.equal(submitted.history[0].actorName, payeeMaker.email);
        assert.equal((await disputes.get(id, payerMaker)).history[0].actorName, null);
        assert.equal((await disputes.get(id, hubMaker)).history[0].actorName, null);
        assert.equal('actorEmail' in submitted.history[0], false);
        assert.equal('actorId' in submitted.history[0], false);
        const [audit] = await source.query('SELECT actor_email FROM transaction_dispute_events WHERE id = ?', [submitted.history[0].id]);
        assert.equal(audit.actor_email, payeeMaker.email);
        const file = submitted.history[0].evidence[0];
        assert.deepEqual(await disputes.download(id, file.id, payerMaker), document);
        await assert.rejects(disputes.download(id, file.id, outsider), {status: 404});
        await assert.rejects(disputes.download('another-transfer', file.id, payeeMaker), {status: 404});
        await assert.rejects(act(id, payeeMaker, Action.Approve), {status: 403});
        await assert.rejects(act(id, payerChecker, Action.Approve), {status: 403});
        await assert.rejects(act(id, payeeChecker, Action.Reject, {note: ' '}), {status: 400});
        const rejected = await act(id, payeeChecker, Action.Reject, {note: 'Ledger reference missing'});
        assert.equal(rejected.status, Status.PendingResolution);
        assert.equal(rejected.resolution, null);
        assert.equal(rejected.history[0].resolution, Resolution.ManualCredit);
        assert.equal(rejected.history[0].note, 'Ledger reference missing');

        const resubmitted = await act(id, payeeMaker, Action.SubmitResolution, {resolution: Resolution.CreditPosted}, [document]);
        assert.equal(resubmitted.status, Status.ResolutionApproval);
        const approval = {action: Action.Approve, version: resubmitted.version};
        const attempts = await Promise.allSettled([
            disputes.apply(id, payeeChecker, approval, []),
            disputes.apply(id, payeeChecker, approval, []),
        ]);
        assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
        const stale = attempts.find((attempt) => attempt.status === 'rejected');
        assert.equal(stale?.reason.status, 409);
        const resolved = await act(id, payerMaker, Action.Comment, {note: 'Closure confirmed'});
        assert.equal(resolved.status, Status.Resolved);
        assert.equal(resolved.resolution, Resolution.CreditPosted);
        assert.equal(resolved.payeeDispute, true);
        assert.ok(resolved.resolvedAt);
        assert.deepEqual(resolved.history.map((event) => event.action), [
            'approve', 'submit-resolution', 'reject', 'submit-resolution', 'assign', 'report',
        ]);
        assert.equal(resolved.comments.at(-1)?.note, 'Closure confirmed');
        assert.equal(resolved.actions.includes(Action.Report), false);
    });

    it('rolls back a rejected refund and resolves on payer checker approval', async () => {
        const id = 'reported-credit';
        await transfer(id);
        await reportAndAssign(id, Type.Credit);
        await act(id, payeeMaker, Action.SubmitResolution, {resolution: Resolution.CancelDebit}, [document]);
        assert.equal((await act(id, payeeChecker, Action.Approve)).status, Status.PendingDebitCancel);
        await assert.rejects(act(id, payerMaker, Action.SubmitDebitCancel, {}, [image, document]), {status: 400});
        await assert.rejects(act(id, payeeMaker, Action.SubmitDebitCancel, {}, [image]), {status: 403});
        assert.equal((await act(id, payerMaker, Action.SubmitDebitCancel, {}, [image])).status, Status.DebitCancelApproval);
        const debitRejected = await act(id, payerChecker, Action.Reject);
        assert.equal(debitRejected.status, Status.PendingDebitCancel);
        assert.equal(debitRejected.resolution, Resolution.CancelDebit);
        await act(id, payerMaker, Action.SubmitDebitCancel, {}, [image]);
        await assert.rejects(act(id, hubMaker, Action.Approve), {status: 403});
        const closed = await act(id, payerChecker, Action.Approve);
        assert.equal(closed.history[0].fromStatus, Status.DebitCancelApproval);
        assert.equal(closed.history[0].toStatus, Status.Resolved);
        assert.equal(closed.resolution, Resolution.CancelDebit);
        assert.equal(closed.status, Status.Resolved);
        assert.equal(closed.payeeDispute, true);
        assert.equal(closed.payerDispute, false);
    });

    it('enforces the report delay and resolves payer cases with or without a refund', async () => {
        await transfer('too-recent', TransferState.Committed, new Date());
        await assert.rejects(act('too-recent', payerMaker, Action.Report, {type: Type.Credit}, [document]), {status: 409});
        await transfer('failed-debit', TransferState.Aborted);
        await assert.rejects(act('failed-debit', payerMaker, Action.Report, {type: Type.Credit}, [document]), {status: 400});
        await reportAndAssign('failed-debit', Type.Debit);
        await act('failed-debit', payerMaker, Action.SubmitResolution, {resolution: Resolution.CancelDebit}, [image]);
        const refunded = await act('failed-debit', payerChecker, Action.Approve);
        assert.equal(refunded.status, Status.Resolved);
        assert.equal(refunded.payerDispute, true);
        assert.equal(refunded.payeeDispute, false);

        await transfer('missing-debit');
        await reportAndAssign('missing-debit', Type.Debit);
        assert.equal(
            (await act('missing-debit', payerMaker, Action.SubmitResolution, {resolution: Resolution.ManualDebit}, [document])).status,
            Status.ResolutionApproval,
        );
        const posted = await act('missing-debit', payerChecker, Action.Approve);
        assert.equal(posted.status, Status.Resolved);
        assert.equal(posted.payerDispute, true);
        assert.equal(posted.resolution, Resolution.ManualDebit);

        const criteria: FindTransactionsQuery.Criteria = {disputeFilters: {payerDispute: true, status: Status.Resolved}};
        const scope = new FindTransactionsQuery.AccessScope('payer');
        assert.deepEqual(await transfers.countForReport(criteria, 10, scope), {count: 2, capped: false});
        assert.equal((await transfers.findForReport(criteria, new FindTransactionsQuery.Order(), undefined, 10, scope)).records.length, 2);
        assert.deepEqual(
            await transfers.countForReport(criteria, 10, new FindTransactionsQuery.AccessScope('other-dfsp')),
            {count: 0, capped: false},
        );
    });

    it('rolls back stale batches, respects stage grants and skips a checker’s own submission', async () => {
        const ids = ['batch-a', 'batch-b'];
        for (const id of ids) {
            await transfer(id);
            await reportAndAssign(id, Type.Credit);
        }
        const rows = ids.map((transferId) => ({transferId, version: 2}));
        const submit = {action: Action.SubmitResolution, version: 2, note: 'Posted', resolution: Resolution.ManualCredit};
        const restricted = {...payeeMaker, grants: ['dispute.view', 'dispute.cancelDebit.submit']};
        await assert.rejects(disputes.applyBatch(rows, restricted, submit, [document]), {status: 403});
        await assert.rejects(disputes.applyBatch([rows[0], {...rows[1], version: 1}], payeeMaker, submit, [document]), {status: 409});
        assert.equal((await disputes.get(ids[0], payeeMaker)).version, 2);
        await disputes.applyBatch([rows[0]], payeeMaker, submit, [document]);
        const other = {...payeeChecker, grants: ['dispute.view', 'dispute.resolve.submit']};
        await disputes.applyBatch([rows[1]], other, submit, [document]);
        const query = ids.map((correlationId) => ({correlationId, payerId: 'private', payeeId: 'private'}));
        const own = await disputes.queueDetails(query, payeeMaker);
        assert.equal('payerId' in own[0] || 'payeeId' in own[0], false);
        assert.equal(own[0].submittedByMe, true);
        assert.equal(own[0].submittedBy?.actorName, payeeMaker.email);
        assert.equal(own[1].submittedByMe, false);
        assert.equal((await disputes.queueDetails(query, hubMaker))[0].submittedBy?.actorName, null);
        const approvals = rows.map((row) => ({...row, version: 3}));
        const approve = {action: Action.Approve, version: 3};
        assert.deepEqual(await disputes.applyBatch(approvals, payeeMaker, approve, [], true), {updated: 1, skipped: 1});
        assert.equal((await disputes.get(ids[0], payeeMaker)).status, Status.ResolutionApproval);
        const before = await disputes.get(ids[1], payeeMaker);
        assert.equal(before.status, Status.Resolved);
        const after = await act(ids[1], restricted, Action.Comment, {note: 'Archived receipt'}, [document]);
        assert.equal(after.version, before.version);
        assert.deepEqual(after.history, before.history);
        const [, details] = await disputes.queueDetails(query, payerMaker);
        assert.equal(details.resolvedBy?.actorName, null);
        assert.equal(details.historyCount, before.history.length);
        assert.equal(details.commentCount, before.comments.length + 1);
    });

    it('filters dispute queues by participant, dispute type and stage before pagination', async () => {
        const examples = [
            {id: 'queue-outgoing-credit', payer: 'queue-dfsp', payee: 'counterparty', type: Type.Credit, status: Status.PendingResolution},
            {id: 'queue-outgoing-check', payer: 'queue-dfsp', payee: 'counterparty', type: Type.Credit, status: Status.ResolutionApproval},
            {id: 'queue-self-credit', payer: 'queue-dfsp', payee: 'queue-dfsp', type: Type.Credit, status: Status.PendingResolution},
            {id: 'queue-incoming-credit', payer: 'counterparty', payee: 'queue-dfsp', type: Type.Credit, status: Status.PendingResolution},
            {id: 'queue-outgoing-debit', payer: 'queue-dfsp', payee: 'counterparty', type: Type.Debit, status: Status.PendingResolution},
            {id: 'queue-outgoing-refund', payer: 'queue-dfsp', payee: 'counterparty', type: Type.Credit, status: Status.PendingDebitCancel},
        ];
        for (const example of examples) {
            const date = new Date(Date.now() - 20 * 60_000);
            await transfers.upsert({
                correlationId: example.id, payerFsp: example.payer, payeeFsp: example.payee,
                transactionStartedAt: date, transactionCompletedAt: date, error: false,
            });
            await source.getRepository(Transaction).update({correlationId: example.id}, {
                disputeType: example.type, disputeResolutionStatus: example.status,
            });
        }

        const criteria: FindTransactionsQuery.Criteria = {
            payerFsp: 'queue-dfsp',
            disputeFilters: {type: Type.Credit, statuses: [Status.PendingResolution, Status.ResolutionApproval]},
        };
        const scope = new FindTransactionsQuery.AccessScope('queue-dfsp');
        const order = new FindTransactionsQuery.Order();
        const first = await transfers.find(criteria, new FindTransactionsQuery.Cursor(undefined, undefined, 2), order, scope);
        assert.equal(first.records.length, 2);
        assert.equal(first.pageInfo.hasNext, true);
        const next = await transfers.find(criteria, new FindTransactionsQuery.Cursor(
            FindTransactionsQuery.Cursor.Position.Next, first.pageInfo.endCursor, 2,
        ), order, scope);
        assert.deepEqual(
            new Set([...first.records, ...next.records].map((record) => record.correlationId)),
            new Set(['queue-outgoing-credit', 'queue-outgoing-check', 'queue-self-credit']),
        );
        assert.equal(next.pageInfo.hasNext, false);

        const counts = await transfers.countDisputesByStatus(criteria, scope);
        assert.deepEqual(Object.fromEntries(counts.map(({status, count}) => [status, count])), {
            [Status.PendingResolution]: 2, [Status.ResolutionApproval]: 1,
        });
        assert.deepEqual(
            await transfers.countDisputesByStatus(criteria, new FindTransactionsQuery.AccessScope('unrelated')),
            [],
        );
    });
});
