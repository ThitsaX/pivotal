// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {In, type Repository} from 'typeorm';
import {DbTarget} from '@shared/typeorm';
import {SystemAsset, SystemAssetKey, SystemAssetRepository} from '@core/system/domain';

const {PORTAL_LOGO, PORTAL_FAVICON} = SystemAssetKey;

function createRepository(writer: object, reader: object = {}) {
    return new SystemAssetRepository(writer as Repository<SystemAsset>, reader as Repository<SystemAsset>);
}

describe('SystemAssetRepository.findByAssetKey', () => {
    it('uses the reader by default', async t => {
        const findOne = t.mock.fn(async () => null);
        const repository = createRepository({}, {findOne});

        assert.equal(await repository.findByAssetKey(PORTAL_LOGO), null);
        assert.deepEqual(findOne.mock.calls[0].arguments, [{where: {assetKey: PORTAL_LOGO}}]);
    });

    it('uses the writer when explicitly requested', async t => {
        const asset = new SystemAsset();
        asset.assetKey = PORTAL_FAVICON;
        const findOne = t.mock.fn(async () => asset);
        const repository = createRepository({findOne});

        assert.equal(await repository.findByAssetKey(PORTAL_FAVICON, DbTarget.Write), asset);
        assert.deepEqual(findOne.mock.calls[0].arguments, [{where: {assetKey: PORTAL_FAVICON}}]);
    });
});

describe('SystemAssetRepository.findByAssetKeys', () => {
    it('reads only the requested asset and object keys from the writer', async t => {
        const find = t.mock.fn(async () => []);
        const repository = createRepository({find});

        await repository.findByAssetKeys([PORTAL_LOGO, PORTAL_FAVICON]);

        assert.deepEqual(find.mock.calls[0].arguments, [{
            select: {assetKey: true, objectKey: true},
            where: {assetKey: In([PORTAL_LOGO, PORTAL_FAVICON])},
        }]);
    });
});

describe('System asset transactions', () => {
    const logo = {
        assetKey: PORTAL_LOGO, objectKey: 'new.png', fileName: 'logo.png',
        fileSize: '123', contentType: 'image/png',
    };
    const current = {id: '11', createdBy: '10', assetKey: PORTAL_LOGO, objectKey: 'old.png'};

    function setup() {
        const state = {transactions: 0, saved: [] as Partial<SystemAsset>[], deleted: [] as string[]};
        const manager = {
            async findOne(_entity: typeof SystemAsset, options: {where: {assetKey: SystemAssetKey}}) {
                return options.where.assetKey === PORTAL_LOGO ? current : null;
            },
            create: (_entity: typeof SystemAsset, data: Partial<SystemAsset>) => data,
            async save(row: Partial<SystemAsset>) {
                state.saved.push(row);
            },
            async delete(entity: typeof SystemAsset, id: string) {
                assert.equal(entity, SystemAsset);
                state.deleted.push(id);
            },
        };
        async function transaction(run: (em: typeof manager) => Promise<string[]>) {
            state.transactions++;
            return run(manager);
        }

        const repository = createRepository({manager: {transaction}});
        return {repository, state};
    }

    it('replaces both assets in one transaction and returns only the replaced object key', async () => {
        const {repository, state} = setup();
        const icon = {...logo, assetKey: PORTAL_FAVICON, objectKey: 'icon.png'};

        const previousKeys = await repository.replaceMany([logo, icon], '42');

        assert.deepEqual(previousKeys, ['old.png']);
        assert.equal(state.transactions, 1);
        assert.deepEqual(state.saved, [
            {...logo, id: '11', createdBy: '10', updatedBy: '42'},
            {...icon, createdBy: '42', updatedBy: '42'},
        ]);
    });

    it('deletes existing assets and skips missing records', async () => {
        const {repository, state} = setup();

        const previousKeys = await repository.deleteMany([PORTAL_LOGO, PORTAL_FAVICON]);

        assert.deepEqual(previousKeys, ['old.png']);
        assert.equal(state.transactions, 1);
        assert.deepEqual(state.deleted, ['11']);
    });
});
