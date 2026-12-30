import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {Transaction} from '../../../../../packages/core/audit/domain/model/transaction.model';
import {FindTransactionsQuery} from '../../../../../packages/core/audit/domain/query/find-transactions.query';
import {TransactionRepository} from '../../../../../packages/core/audit/domain/repository/transaction.repository';

class CapturingQueryBuilder {
    readonly where: Array<{sql: string; params?: Record<string, unknown>}> = [];
    selected: string[] = [];
    records: Transaction[] = [];

    select(columns?: string[]): this {
        this.selected = columns ?? [];
        return this;
    }

    andWhere(sql: string, params?: Record<string, unknown>): this {
        this.where.push({sql, params});
        return this;
    }

    orderBy(): this {
        return this;
    }

    addOrderBy(): this {
        return this;
    }

    limit(): this {
        return this;
    }

    async getMany(): Promise<Transaction[]> {
        return this.records;
    }
}

describe('TransactionRepository', () => {

    it('filters by payer and payee home transaction IDs', async () => {
        const queryBuilder = new CapturingQueryBuilder();
        const readRepository = {
            createQueryBuilder(): CapturingQueryBuilder {
                return queryBuilder;
            },
        };
        const repository = new TransactionRepository({} as never, readRepository as never);
        const criteria = new FindTransactionsQuery.Criteria(
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            'payer-home-1',
            'payee-home-1',
        );

        await repository.find(
            criteria,
            new FindTransactionsQuery.Cursor(),
            new FindTransactionsQuery.Order(),
        );

        assert.deepEqual(queryBuilder.where, [
            {
                sql: 'transaction.payerHomeTransactionId = :payerHomeTransactionId',
                params: {payerHomeTransactionId: 'payer-home-1'},
            },
            {
                sql: 'transaction.payeeHomeTransactionId = :payeeHomeTransactionId',
                params: {payeeHomeTransactionId: 'payee-home-1'},
            },
        ]);
    });

    it('should serialize JSON columns before executing raw upsert', async () => {
        const queries: Array<{sql: string; params: unknown[]}> = [];
        const writeRepository = {
            async query(sql: string, params: unknown[]): Promise<Array<{id: string}>> {
                queries.push({sql, params});

                if (sql.startsWith('SELECT id FROM transactions')) {
                    return [{id: 'txn-1'}];
                }

                return [];
            },
        };
        const readRepository = {
            async findOne(): Promise<null> {
                return null;
            },
        };
        const repository = new TransactionRepository(writeRepository as never, readRepository as never);
        const occurredAt = new Date('2026-04-16T15:45:00.000Z');
        const partiesResponse = {
            party: {
                partyIdInfo: {
                    fspId: 'wallet2',
                    partyIdType: 'MSISDN',
                    partyIdentifier: '959123456789',
                },
            },
        };

        const id = await repository.upsert({
            correlationId: 'corr-1',
            payerFsp: 'payerfsp',
            payeeFsp: 'payeefsp',
            transactionStartedAt: occurredAt,
            error: false,
            partiesRespondedAt: occurredAt,
            partiesResponse,
            connectorPartiesRespondedAt: occurredAt,
            createdAt: occurredAt,
        });

        assert.equal(queries.length, 2);
        assert.equal(id, 'txn-1');
        assert.match(queries[0]?.sql ?? '', /INSERT INTO transactions/);
        const columns = /INSERT INTO transactions\s*\(([\s\S]*?)\)\s*VALUES/.exec(queries[0]?.sql ?? '')?.[1]
            .split(',').map((column) => column.trim());
        assert.ok(columns);
        assert.equal(columns[0], 'correlation_id');
        assert.ok(!columns.includes('id'));
        assert.equal(queries[0]?.params[0], 'corr-1');
        assert.match(
            queries[0]?.sql ?? '',
            /WHEN transactions\.payer_id IS NOT NULL AND VALUES\(payer_id\) IS NULL THEN transactions\.payer_fsp/,
        );
        assert.match(
            queries[0]?.sql ?? '',
            /WHEN transactions\.payee_id IS NOT NULL AND VALUES\(payee_id\) IS NULL THEN transactions\.payee_fsp/,
        );
        assert.equal(
            queries[0]?.params[30],
            JSON.stringify(partiesResponse),
        );
        assert.ok(columns.includes('payer_name'));
        assert.ok(columns.includes('payee_name'));
        assert.equal(queries[0]?.params.length, columns.length);
        assert.equal(queries[0]?.params[columns.indexOf('payer_name')], null);
        assert.equal(queries[0]?.params[columns.indexOf('payee_name')], null);
        assert.match(
            queries[0]?.sql ?? '',
            /payer_name = COALESCE\(transactions\.payer_name, VALUES\(payer_name\)\)/,
        );
        assert.match(
            queries[0]?.sql ?? '',
            /payee_name = COALESCE\(transactions\.payee_name, VALUES\(payee_name\)\)/,
        );
    });

    it('saves new entities by correlation ID and preserves database BIGINT IDs exactly', async () => {
        const writeRepository = {
            async query(sql: string): Promise<Array<{id: string}>> {
                return sql.startsWith('SELECT id FROM transactions') ? [{id: '887906513165762561'}] : [];
            },
            async save(): Promise<never> {
                throw new Error('Must not use ORM-generated BIGINT insert IDs');
            },
        };
        const repository = new TransactionRepository(writeRepository as never, {} as never);
        const entity = Object.assign(new Transaction(), {
            correlationId: 'new-transfer',
            payerFsp: 'payer',
            payeeFsp: 'payee',
            transactionStartedAt: new Date('2026-09-15T21:13:29.246Z'),
            error: false,
        });

        assert.equal(await repository.save(entity), entity);
        assert.equal(entity.id, '887906513165762561');
    });

    it('resolves disputes with a direct idempotent update by correlation ID', async () => {
        const queries: Array<{sql: string; params: unknown[]}> = [];
        const writeRepository = {
            async query(sql: string, params: unknown[]): Promise<{affectedRows: number}> {
                queries.push({sql, params});

                return {affectedRows: 1};
            },
        };
        const repository = new TransactionRepository(writeRepository as never, {} as never);
        const occurredAt = new Date('2026-10-07T10:15:30.123Z');

        const resolved = await repository.resolveDispute('transfer-1', occurredAt);

        assert.equal(resolved, true);
        assert.equal(queries.length, 1);
        assert.match(queries[0]?.sql ?? '', /UPDATE transactions/);
        assert.match(queries[0]?.sql ?? '', /possible_dispute = IF\(patch_failed_at IS NULL OR patch_failed_at <= \?, FALSE, possible_dispute\)/);
        assert.match(queries[0]?.sql ?? '', /dispute_resolved_at = CASE\s+WHEN dispute_resolution_status IS NULL/);
        assert.match(queries[0]?.sql ?? '', /WHERE correlation_id = \?/);
        assert.deepEqual(queries[0]?.params, [...Array(6).fill(occurredAt), 'transfer-1']);
    });

    it('reports unresolved when the direct dispute update matches no transaction', async () => {
        const writeRepository = {
            async query(): Promise<{affectedRows: number}> {
                return {affectedRows: 0};
            },
        };
        const repository = new TransactionRepository(writeRepository as never, {} as never);

        const resolved = await repository.resolveDispute('missing-transfer', new Date());

        assert.equal(resolved, false);
    });

    it('selects stored party names only for report downloads', async () => {
        const reportQuery = new CapturingQueryBuilder();
        const listQuery = new CapturingQueryBuilder();
        const namedRecord = Object.assign(new Transaction(), {
            id: '1',
            correlationId: 'transfer-named',
            payerFsp: 'payerfsp',
            payeeFsp: 'payeefsp',
            payerName: 'Aung Min',
            payeeName: null,
            transactionStartedAt: new Date('2026-07-20T03:15:30.000Z'),
        });
        reportQuery.records = [namedRecord];
        const repository = new TransactionRepository({} as never, {
            createQueryBuilder(): CapturingQueryBuilder {
                return reportQuery.selected.length === 0 && listQuery.selected.length === 0
                    ? reportQuery
                    : listQuery;
            },
        } as never);

        const reportPage = await repository.findForReport(
            new FindTransactionsQuery.Criteria(),
            new FindTransactionsQuery.Order(),
            undefined,
            20,
        );

        assert.ok(reportQuery.selected.includes('transaction.payerName'));
        assert.ok(reportQuery.selected.includes('transaction.payeeName'));
        assert.equal(reportPage.records[0]?.payerName, 'Aung Min');
        assert.equal(reportPage.records[0]?.payeeName, null);
        assert.equal(reportPage.records[0]?.transferId, 'transfer-named');

        await repository.find(
            new FindTransactionsQuery.Criteria(),
            new FindTransactionsQuery.Cursor(),
            new FindTransactionsQuery.Order(),
        );

        assert.equal(listQuery.selected.includes('transaction.payerName'), false);
        assert.equal(listQuery.selected.includes('transaction.payeeName'), false);
    });
});
