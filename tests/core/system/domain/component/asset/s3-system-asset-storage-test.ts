// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it, TestContext} from 'node:test';
import {DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client} from '@aws-sdk/client-s3';
import {S3SystemAssetStorage, SystemAssetFormats, SystemAssetKey, SystemAssetStorageSettings} from '@core/system/domain';

function createStorage(t: TestContext) {
    const settings = new SystemAssetStorageSettings(true, 'pivotal', {region: 'us-east-1'});
    const storage = new S3SystemAssetStorage(settings);
    t.after(() => storage.onModuleDestroy());
    return storage;
}

describe('S3SystemAssetStorage', () => {
    it('uploads private objects with distinct ULIDs and the correct folder and extension', async (t) => {
        const storage = createStorage(t);
        const send = t.mock.method(S3Client.prototype, 'send', async () => ({}));
        const bytes = Buffer.from('image');
        const logo = await storage.upload({assetKey: SystemAssetKey.PORTAL_LOGO, bytes, ...SystemAssetFormats.png});
        const next = await storage.upload({assetKey: SystemAssetKey.PORTAL_LOGO, bytes, ...SystemAssetFormats.png});
        const icon = await storage.upload({assetKey: SystemAssetKey.PORTAL_FAVICON, bytes, ...SystemAssetFormats.ico});
        assert.match(logo, /^system-assets\/portal-logo\/[0-7][0-9A-HJKMNP-TV-Z]{25}\.png$/);
        assert.notEqual(logo, next);
        assert.match(icon, /^system-assets\/portal-favicon\/[0-7][0-9A-HJKMNP-TV-Z]{25}\.ico$/);
        const command = send.mock.calls[0].arguments[0];
        assert.ok(command instanceof PutObjectCommand);
        assert.deepEqual(command.input, {
            Bucket: 'pivotal', Key: logo, Body: bytes, ContentType: 'image/png', ContentLength: bytes.length,
        });
    });

    it('keeps the Microsoft ICO content type when uploading a favicon', async (t) => {
        const storage = createStorage(t);
        const send = t.mock.method(S3Client.prototype, 'send', async () => ({}));
        const key = await storage.upload({
            assetKey: SystemAssetKey.PORTAL_FAVICON,
            bytes: Buffer.from('icon'),
            ...SystemAssetFormats.ico,
            contentType: 'image/vnd.microsoft.icon',
        });
        assert.ok(key.endsWith('.ico'));
        const command = send.mock.calls[0].arguments[0];
        assert.ok(command instanceof PutObjectCommand);
        assert.equal(command.input.ContentType, 'image/vnd.microsoft.icon');
    });

    it('downloads an asset using its stored object key', async (t) => {
        const storage = createStorage(t);
        const key = 'system-assets/portal-logo/logo.png';
        const bytes = Buffer.from('image');
        const send = t.mock.method(S3Client.prototype, 'send', async () => ({
            Body: {transformToByteArray: async () => bytes},
        }));

        assert.deepEqual(await storage.download(key), bytes);

        const command = send.mock.calls[0].arguments[0];
        assert.ok(command instanceof GetObjectCommand);
        assert.deepEqual(command.input, {Bucket: 'pivotal', Key: key});
    });

    it('deletes an asset using its stored object key', async (t) => {
        const storage = createStorage(t);
        const key = 'system-assets/portal-logo/logo.png';
        const send = t.mock.method(S3Client.prototype, 'send', async () => ({}));

        await storage.delete(key);

        const command = send.mock.calls[0].arguments[0];
        assert.ok(command instanceof DeleteObjectCommand);
        assert.deepEqual(command.input, {Bucket: 'pivotal', Key: key});
    });

    for (const key of [
        'reports/transactions/report.zip',
        'system-assets/portal-logo/other/logo.png',
        'system-assets/portal-favicon/',
        'logo.png',
    ]) {
        it(`rejects an invalid folder or missing filename before contacting S3: ${key}`, async (t) => {
            const send = t.mock.method(S3Client.prototype, 'send', async () => ({}));
            const storage = createStorage(t);
            await assert.rejects(storage.delete(key), /Invalid system asset/);
            await assert.rejects(storage.download(key), /Invalid system asset/);
            assert.equal(send.mock.callCount(), 0);
        });
    }

    it('disables all operations when S3 is off or the bucket is missing', async () => {
        for (const settings of [new SystemAssetStorageSettings(false, 'pivotal', {}),
            new SystemAssetStorageSettings(true, '', {})]) {
            const storage = new S3SystemAssetStorage(settings);
            assert.equal(storage.enabled, false);
            await assert.rejects(storage.upload({assetKey: SystemAssetKey.PORTAL_LOGO, bytes: Buffer.alloc(1), ...SystemAssetFormats.png}), /disabled/);
            await assert.rejects(storage.download('key'), /disabled/);
            await assert.rejects(storage.delete('key'), /disabled/);
        }
    });
});
