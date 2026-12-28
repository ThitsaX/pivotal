// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it, TestContext} from 'node:test';
import {BadRequestException} from '@nestjs/common';
import {
    SystemAssetFormats, SystemAssetImageProcessor, SystemAssetKey, SystemAssetService,
    UploadSystemAssetCommand, UploadSystemAssetHandler,
} from '@core/system/domain';

const {PORTAL_LOGO, PORTAL_FAVICON} = SystemAssetKey;
const logo = {assetKey: PORTAL_LOGO, bytes: Buffer.from('logo'), ...SystemAssetFormats.jpeg};
const icon = {assetKey: PORTAL_FAVICON, bytes: Buffer.from('icon'), ...SystemAssetFormats.png};

function setup(t: TestContext) {
    const processor = {
        validate: t.mock.fn<SystemAssetImageProcessor['validate']>(async key => key === PORTAL_LOGO ? logo : icon),
        generateFavicon: t.mock.fn<SystemAssetImageProcessor['generateFavicon']>(async () => icon),
    };
    const service = {
        saveMany: t.mock.fn<SystemAssetService['saveMany']>(async () => {}),
    };
    const handler = new UploadSystemAssetHandler(processor, service as unknown as SystemAssetService);
    return {handler, processor, service};
}

describe('UploadSystemAssetHandler', () => {
    it('saves only the logo by default', async t => {
        const {handler, processor, service} = setup(t);
        const input = new UploadSystemAssetCommand.Input(PORTAL_LOGO, 'brand.jpg', logo.bytes, '42');

        await handler.execute(new UploadSystemAssetCommand(input));

        assert.deepEqual(processor.validate.mock.calls[0].arguments, [PORTAL_LOGO, logo.bytes]);
        assert.equal(processor.generateFavicon.mock.callCount(), 0);
        assert.deepEqual(service.saveMany.mock.calls[0].arguments, [[{...logo, fileName: 'brand.jpg'}], '42']);
    });

    it('saves an uploaded favicon without generating another one', async t => {
        const {handler, processor, service} = setup(t);
        const input = new UploadSystemAssetCommand.Input(PORTAL_FAVICON, 'tab.png', icon.bytes, '42');

        await handler.execute(new UploadSystemAssetCommand(input));

        assert.deepEqual(processor.validate.mock.calls[0].arguments, [PORTAL_FAVICON, icon.bytes]);
        assert.equal(processor.generateFavicon.mock.callCount(), 0);
        assert.deepEqual(service.saveMany.mock.calls[0].arguments, [[{...icon, fileName: 'tab.png'}], '42']);
    });

    it('saves the logo and generated favicon together when requested', async t => {
        const {handler, processor, service} = setup(t);
        const input = new UploadSystemAssetCommand.Input(PORTAL_LOGO, 'brand.jpg', logo.bytes, '42', true);

        await handler.execute(new UploadSystemAssetCommand(input));

        assert.deepEqual(processor.generateFavicon.mock.calls[0].arguments, [logo]);
        assert.equal(service.saveMany.mock.callCount(), 1);
        assert.deepEqual(service.saveMany.mock.calls[0].arguments, [
            [{...logo, fileName: 'brand.jpg'}, {...icon, fileName: 'favicon.png'}],
            '42',
        ]);
    });

    it('skips generation and saving when validation fails', async t => {
        const {handler, processor, service} = setup(t);
        processor.validate.mock.mockImplementationOnce(async () => { throw new BadRequestException(); });
        const input = new UploadSystemAssetCommand.Input(PORTAL_LOGO, 'bad.jpg', Buffer.alloc(0), '42', true);

        await assert.rejects(handler.execute(new UploadSystemAssetCommand(input)), BadRequestException);
        assert.equal(processor.generateFavicon.mock.callCount(), 0);
        assert.equal(service.saveMany.mock.callCount(), 0);
    });
});
