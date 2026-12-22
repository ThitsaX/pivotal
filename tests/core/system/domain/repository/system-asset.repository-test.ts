// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it, TestContext} from 'node:test';
import {DataSource} from 'typeorm';
import {DbTarget} from '@shared/typeorm';
import {SystemAsset, SystemAssetKey, SystemAssetRepository} from '@core/system/domain';

function createRepository(t: TestContext) {
    const asset = new SystemAsset();
    asset.assetKey = SystemAssetKey.PORTAL_FAVICON;
    const createStore = () => new DataSource({type: 'mysql'}).getRepository(SystemAsset);
    const reader = createStore();
    const writer = createStore();
    const read = t.mock.method(reader, 'findOne', async () => null);
    const writeLookup = t.mock.method(writer, 'findOne', async () => asset);
    const save = t.mock.method(writer, 'save', async (value: SystemAsset) => value);
    const repository = new SystemAssetRepository(writer, reader);
    return {asset, read, writeLookup, save, repository};
}

describe('SystemAssetRepository', () => {
    it('looks up the requested asset key on the reader by default', async t => {
        const {asset, read, writeLookup, repository} = createRepository(t);
        assert.equal(await repository.findByAssetKey(asset.assetKey), null);
        assert.deepEqual(read.mock.calls[0].arguments, [{where: {assetKey: asset.assetKey}}]);
        assert.equal(writeLookup.mock.callCount(), 0);
    });

    it('looks up the requested asset key on the writer when explicitly requested', async t => {
        const {asset, read, writeLookup, repository} = createRepository(t);
        assert.equal(await repository.findByAssetKey(asset.assetKey, DbTarget.Write), asset);
        assert.deepEqual(writeLookup.mock.calls[0].arguments, [{where: {assetKey: asset.assetKey}}]);
        assert.equal(read.mock.callCount(), 0);
    });

    it('saves the supplied asset through the writer', async t => {
        const {asset, save, repository} = createRepository(t);
        assert.equal(await repository.save(asset), asset);
        assert.equal(save.mock.callCount(), 1);
        assert.equal(save.mock.calls[0].arguments[0], asset);
    });
});
