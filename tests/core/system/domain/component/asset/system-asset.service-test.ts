// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it, Mock, TestContext} from 'node:test';
import {ServiceUnavailableException} from '@nestjs/common';
import {DbTarget} from '@shared/typeorm';
import {
    S3SystemAssetStorage, SystemAsset, SystemAssetFormats, SystemAssetKey, SystemAssetRepository, SystemAssetService,
} from '@core/system/domain';

const {PORTAL_LOGO, PORTAL_FAVICON} = SystemAssetKey;
const logo = {assetKey: PORTAL_LOGO, fileName: 'logo.png', bytes: Buffer.from('logo'), ...SystemAssetFormats.png};
const icon = {...logo, assetKey: PORTAL_FAVICON, fileName: 'favicon.png', bytes: Buffer.from('ico')};

const bytes = Buffer.from('image');
const storedLogo = Object.assign(new SystemAsset(), {objectKey: 'stored.png', contentType: 'image/png'});

function callsOf<Args extends unknown[]>(fn: Mock<(...args: Args) => unknown>) {
    return fn.mock.calls.map(call => call.arguments);
}

function setup(t: TestContext) {
    const storage = {
        enabled: true,
        upload: t.mock.fn<S3SystemAssetStorage['upload']>(async asset =>
            asset.assetKey === PORTAL_LOGO ? 'new-logo.png' : 'new-icon.png'),
        download: t.mock.fn(async () => bytes),
        delete: t.mock.fn(async () => {}),
    };

    const repository = {
        findByAssetKeys: t.mock.fn<SystemAssetRepository['findByAssetKeys']>(async () => [
            {assetKey: PORTAL_LOGO, objectKey: 'system-assets/portal-logo/01ARZ3NDEKTSV4RRFFQ69G5FAV.jpg'},
            {assetKey: PORTAL_FAVICON, objectKey: 'system-assets/portal-favicon/01ARZ3NDEKTSV4RRFFQ69G5FAW.ico'},
        ]),
        findByAssetKey: t.mock.fn<SystemAssetRepository['findByAssetKey']>(async () => storedLogo),
        replaceMany: t.mock.fn<SystemAssetRepository['replaceMany']>(async rows => {
            assert.equal(storage.upload.mock.callCount(), rows.length);
            assert.equal(storage.delete.mock.callCount(), 0);
            return ['old-logo.png', 'old-icon.png'];
        }),
        deleteMany: t.mock.fn(async () => ['old-logo.png', 'old-icon.png']),
    };

    const service = new SystemAssetService(
        repository as unknown as SystemAssetRepository,
        storage as unknown as S3SystemAssetStorage,
    );
    return {service, repository, storage};
}

describe('SystemAssetService', () => {
    it('uploads assets, saves metadata and deletes previous files', async t => {
        const {service, repository, storage} = setup(t);

        await service.saveMany([logo, icon], '42');

        const metadata = [
            {assetKey: PORTAL_LOGO, fileName: 'logo.png', objectKey: 'new-logo.png', contentType: 'image/png', fileSize: '4'},
            {assetKey: PORTAL_FAVICON, fileName: 'favicon.png', objectKey: 'new-icon.png', contentType: 'image/png', fileSize: '3'},
        ];
        assert.deepEqual(callsOf(storage.upload), [[logo], [icon]]);
        assert.deepEqual(callsOf(repository.replaceMany), [[metadata, '42']]);
        assert.deepEqual(callsOf(storage.delete), [['old-logo.png'], ['old-icon.png']]);
    });

    it('skips the database save if an upload fails', async t => {
        const {service, repository, storage} = setup(t);
        storage.upload.mock.mockImplementationOnce(async () => { throw new Error('Upload failed'); }, 1);

        await assert.rejects(service.saveMany([logo, icon], '42'), /Upload failed/);
        assert.deepEqual(callsOf(storage.upload), [[logo], [icon]]);
        assert.equal(repository.replaceMany.mock.callCount(), 0);
        assert.equal(storage.delete.mock.callCount(), 0);
    });

    it('continues cleanup when one object cannot be deleted', async t => {
        const {service, repository, storage} = setup(t);
        const keys = [PORTAL_LOGO, PORTAL_FAVICON];
        storage.delete.mock.mockImplementationOnce(async () => { throw new Error('Delete failed'); });

        await service.deleteMany(keys);

        assert.deepEqual(callsOf(repository.deleteMany), [[keys]]);
        assert.deepEqual(callsOf(storage.delete), [['old-logo.png'], ['old-icon.png']]);
    });

    it('returns the stored content type and downloaded bytes', async t => {
        const {service, repository, storage} = setup(t);

        const result = await service.get(PORTAL_LOGO);

        assert.deepEqual(callsOf(repository.findByAssetKey), [[PORTAL_LOGO, DbTarget.Write]]);
        assert.deepEqual(callsOf(storage.download), [['stored.png']]);
        assert.deepEqual(result, {bytes, contentType: 'image/png'});
    });

    it('returns null without downloading when the asset record is missing', async t => {
        const {service, repository, storage} = setup(t);
        repository.findByAssetKey.mock.mockImplementation(async () => null);

        assert.equal(await service.get(PORTAL_LOGO), null);
        assert.deepEqual(callsOf(repository.findByAssetKey), [[PORTAL_LOGO, DbTarget.Write]]);
        assert.equal(storage.download.mock.callCount(), 0);
    });

    it('returns null when the download fails', async t => {
        const {service, repository, storage} = setup(t);
        storage.download.mock.mockImplementation(async () => { throw new Error('Download failed'); });

        assert.equal(await service.get(PORTAL_LOGO), null);
        assert.deepEqual(callsOf(repository.findByAssetKey), [[PORTAL_LOGO, DbTarget.Write]]);
        assert.deepEqual(callsOf(storage.download), [['stored.png']]);
    });

    it('reads both versions in one lookup without downloading images', async t => {
        const {service, repository, storage} = setup(t);

        const result = await service.getVersions();

        assert.deepEqual(result, {
            enabled: true,
            versions: {PORTAL_LOGO: '01ARZ3NDEKTSV4RRFFQ69G5FAV', PORTAL_FAVICON: '01ARZ3NDEKTSV4RRFFQ69G5FAW'},
        });
        assert.deepEqual(callsOf(repository.findByAssetKeys), [[[PORTAL_LOGO, PORTAL_FAVICON]]]);
        assert.equal(storage.download.mock.callCount(), 0);
    });

    it('leaves the missing version null when only a custom favicon exists', async t => {
        const {service, repository} = setup(t);
        repository.findByAssetKeys.mock.mockImplementation(async () => [
            {assetKey: PORTAL_FAVICON, objectKey: 'previous.prefix/portal-favicon/01ARZ3NDEKTSV4RRFFQ69G5FAW.png'},
        ]);

        const {versions} = await service.getVersions();

        assert.deepEqual(versions, {PORTAL_LOGO: null, PORTAL_FAVICON: '01ARZ3NDEKTSV4RRFFQ69G5FAW'});
    });

    it('falls back to default assets if the version lookup fails', async t => {
        const {service, repository} = setup(t);
        repository.findByAssetKeys.mock.mockImplementation(async () => { throw new Error('DB unavailable'); });

        assert.deepEqual(await service.getVersions(), {
            enabled: true,
            versions: {PORTAL_LOGO: null, PORTAL_FAVICON: null},
        });
    });

    it('disables changes and returns null when storage is disabled', async t => {
        const {service, repository, storage} = setup(t);
        storage.enabled = false;

        assert.deepEqual(await service.getVersions(), {
            enabled: false,
            versions: {PORTAL_LOGO: null, PORTAL_FAVICON: null},
        });
        assert.equal(repository.findByAssetKeys.mock.callCount(), 0);

        await assert.rejects(service.saveMany([logo], '42'), ServiceUnavailableException);
        await assert.rejects(service.deleteMany([PORTAL_LOGO]), ServiceUnavailableException);
        assert.equal(await service.get(PORTAL_LOGO), null);
        assert.equal(storage.upload.mock.callCount(), 0);
        assert.equal(storage.download.mock.callCount(), 0);
        assert.equal(storage.delete.mock.callCount(), 0);
        assert.equal(repository.replaceMany.mock.callCount(), 0);
        assert.equal(repository.deleteMany.mock.callCount(), 0);
        assert.equal(repository.findByAssetKey.mock.callCount(), 0);
    });
});
