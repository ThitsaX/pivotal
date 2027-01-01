// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it, TestContext} from 'node:test';
import {ConfigService} from '@nestjs/config';
import {WebPivotalSettings} from '../../../packages/apps/web-pivotal/required.settings';

function settings(t: TestContext, values: Record<string, string>) {
    const config = new ConfigService();
    t.mock.method(config, 'get', (name: string) => values[name]);
    return new WebPivotalSettings(config);
}

describe('System asset configuration', () => {
    it('defaults to disabled storage under system-assets/', (t) => {
        const storage = settings(t, {}).systemAssetStorageSettings();
        assert.equal(storage.enabled, false);
        assert.equal(storage.prefix, 'system-assets/');
    });

    it('uses the report connection with an independent prefix', (t) => {
        const web = settings(t, {
            REPORT_S3_ENABLED: 'true',
            REPORT_S3_BUCKET: 'portal',
            REPORT_S3_ENDPOINT: 'http://localhost:9000',
            REPORT_S3_REGION: 'us-west-2',
            REPORT_S3_FORCE_PATH_STYLE: 'true',
            REPORT_S3_ACCESS_KEY_ID: 'test-id',
            REPORT_S3_SECRET_ACCESS_KEY: 'test-secret',
            SYSTEM_ASSET_S3_PREFIX: 'branding',
        });
        const storage = web.systemAssetStorageSettings();
        assert.equal(storage.enabled, true);
        assert.equal(storage.bucket, 'portal');
        assert.equal(storage.prefix, 'branding/');
        assert.equal(web.reportDownloadSettings().s3Prefix, 'reports/');
        assert.deepEqual(storage.clientOptions, {
            endpoint: 'http://localhost:9000',
            region: 'us-west-2',
            forcePathStyle: true,
            credentials: {accessKeyId: 'test-id', secretAccessKey: 'test-secret'},
        });
    });

    it('disables only asset storage under the report prefix', (t) => {
        const web = settings(t, {REPORT_S3_ENABLED: 'true', REPORT_S3_PREFIX: 'exports', SYSTEM_ASSET_S3_PREFIX: 'exports/branding/'});
        assert.equal(web.systemAssetStorageSettings().enabled, false);
        assert.equal(web.reportDownloadSettings().s3Enabled, true);
    });
});
