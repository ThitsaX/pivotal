import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { DfspListController } from '../../../../packages/apps/web-outbound/controllers/dfsp-list.controller';
import { Dfsp, GetDfspListByUsecaseQuery, GetDfspListQuery } from '../../../../packages/core/outbound/domain';
import { ParticipantGroupVisibility } from '../../../../packages/apps/web-outbound/component/participant-group-visibility';

const dfspList: Dfsp[] = [
    {
        id: 2,
        prefix: 101,
        fspId: 'wallet2',
        createdAt: '2025-06-10T12:52:37.000Z',
        status: 'active',
        localeName: 'Demo wallet2',
        dfspType: 'wallet',
        additionalInfo: '{"employees": 10000, "country": "USD" }',
        logoDataType: '',
        logoBase64: '',
        name: 'Demo Wallet 2',
    },
];

function makeController(result: Dfsp[] = dfspList, visibility = ParticipantGroupVisibility.fromConfig()): {
    controller: DfspListController;
    executedQueries: unknown[];
} {
    const executedQueries: unknown[] = [];

    const controller = new DfspListController({
        async execute(query: unknown): Promise<Dfsp[]> {
            executedQueries.push(query);
            return result;
        },
    } as never, visibility);

    return { controller, executedQueries };
}

function assertGetRoute(method: Function, path: string): void {
    assert.equal(Reflect.getMetadata(PATH_METADATA, method), path);
    assert.equal(Reflect.getMetadata(METHOD_METADATA, method), RequestMethod.GET);
}

describe('DfspListController', () => {

    it('registers the DFSP list with count route', () => {
        assertGetRoute(
            DfspListController.prototype.getDfspListWithCount,
            'dfsps-with-prefixes-and-count',
        );
    });

    it('registers the DFSP list with count by use case route', () => {
        assertGetRoute(
            DfspListController.prototype.getDfspListWithCountByUsecase,
            'dfsps-with-prefixes-and-count/:usecase',
        );
    });

    it('returns DFSP list wrapped with total count', async () => {
        const { controller, executedQueries } = makeController();

        const output = await controller.getDfspListWithCount();

        assert.deepEqual(output, {
            totalNumberOfDfsp: 1,
            dfspList,
        });
        assert.equal(executedQueries.length, 1);
        assert.ok(executedQueries[0] instanceof GetDfspListQuery);
    });

    it('returns use case DFSP list wrapped with total count', async () => {
        const { controller, executedQueries } = makeController();

        const output = await controller.getDfspListWithCountByUsecase('PERSON_TO_PERSON');

        assert.deepEqual(output, {
            totalNumberOfDfsp: 1,
            dfspList,
        });
        assert.equal(executedQueries.length, 1);
        assert.ok(executedQueries[0] instanceof GetDfspListByUsecaseQuery);
        assert.equal((executedQueries[0] as GetDfspListByUsecaseQuery).usecase, 'PERSON_TO_PERSON');
    });

    it('filters all routes after fetching and counts only visible records', async () => {
        const list = ['wallet1', 'wallet4', 'mfdp'].map(fspId => ({fspId}));
        const visibility = ParticipantGroupVisibility.fromConfig(
            'fut:wallet4;cug:mfdp', 'live', 'live:live;fut:live,cug,fut;cug:live,cug');
        const { controller } = makeController(list, visibility);
        assert.deepEqual(await controller.getDfspList(), [list[0]]);
        assert.deepEqual(await controller.getDfspList('wallet4'), list);
        assert.deepEqual(await controller.getDfspListByUsecase('PERSON_TO_PERSON', 'mfdp'), [list[0], list[2]]);
        assert.deepEqual(await controller.getDfspListWithCount(), {totalNumberOfDfsp: 1, dfspList: [list[0]]});
        assert.deepEqual(await controller.getDfspListWithCountByUsecase('PERSON_TO_PERSON', 'mfdp'), {
            totalNumberOfDfsp: 2, dfspList: [list[0], list[2]],
        });
        assert.deepEqual(list, [{fspId: 'wallet1'}, {fspId: 'wallet4'}, {fspId: 'mfdp'}]);
    });
});
