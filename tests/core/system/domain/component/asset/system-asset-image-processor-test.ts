// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {BadRequestException} from '@nestjs/common';
import {Transformer} from '@napi-rs/image';
import {SystemAssetKey, SystemAssetImageProcessor} from '@core/system/domain';

const {PORTAL_LOGO, PORTAL_FAVICON} = SystemAssetKey;
const processor = new SystemAssetImageProcessor();

function image(width: number, height = width) {
    return Transformer.fromRgbaPixels(Buffer.alloc(width * height * 4, 255), width, height);
}

function invalid(message: RegExp) {
    return (error: unknown) => error instanceof BadRequestException && message.test(error.message);
}

describe('SystemAssetImageProcessor', () => {
    for (const {format, bytes, extension, contentType} of [
        {format: 'PNG', bytes: image(200).pngSync(), extension: 'png', contentType: 'image/png'},
        {format: 'JPEG', bytes: image(200).jpegSync(), extension: 'jpg', contentType: 'image/jpeg'},
    ]) {
        it(`keeps the original ${format} logo at the minimum resolution`, async () => {
            const logo = await processor.validate(PORTAL_LOGO, bytes);
            assert.equal(logo.bytes, bytes);
            assert.equal(logo.assetKey, PORTAL_LOGO);
            assert.equal(logo.extension, extension);
            assert.equal(logo.contentType, contentType);
        });
    }

    it('accepts a 32 pixel PNG favicon without resizing it', async () => {
        const bytes = image(32).pngSync();
        const icon = await processor.validate(PORTAL_FAVICON, bytes);
        assert.equal(icon.bytes, bytes);
        assert.equal(icon.contentType, 'image/png');
    });

    it('accepts a 16 pixel ICO favicon but rejects a PNG of the same size', async () => {
        const bytes = image(16).icoSync();
        const icon = await processor.validate(PORTAL_FAVICON, bytes);
        assert.equal(icon.bytes, bytes);
        assert.equal(icon.extension, 'ico');
        assert.equal(icon.contentType, 'image/x-icon');
        await assert.rejects(processor.validate(PORTAL_FAVICON, image(16).pngSync()), invalid(/32/));
    });

    it('rejects unknown asset keys and empty uploads', async () => {
        await assert.rejects(processor.validate('OTHER' as SystemAssetKey, image(200).pngSync()), invalid(/key/));
        await assert.rejects(processor.validate(PORTAL_LOGO, Buffer.alloc(0)), invalid(/required/));
    });

    it('enforces each byte limit before decoding', async () => {
        await assert.rejects(processor.validate(PORTAL_LOGO, Buffer.alloc(1024 * 1024 + 1)), invalid(/1024 KB/));
        await assert.rejects(processor.validate(PORTAL_FAVICON, Buffer.alloc(256 * 1024 + 1)), invalid(/256 KB/));
    });

    it('rejects non-images and PNG files with a valid header but truncated pixel data', async () => {
        await assert.rejects(processor.validate(PORTAL_LOGO, Buffer.from('fake.png')), invalid(/corrupted/));
        const png = image(200).pngSync();
        await assert.rejects(processor.validate(PORTAL_LOGO, png.subarray(0, 50)), invalid(/corrupted/));
    });

    it('rejects an ICO logo, a JPEG favicon and unsupported image formats', async () => {
        await assert.rejects(processor.validate(PORTAL_LOGO, image(200).icoSync()), invalid(/JPEG/));
        await assert.rejects(processor.validate(PORTAL_FAVICON, image(64).jpegSync()), invalid(/ICO/));
        await assert.rejects(processor.validate(PORTAL_LOGO, image(200).bmpSync()), invalid(/JPEG/));
    });

    it('rejects non-square images and images below the minimum size', async () => {
        await assert.rejects(processor.validate(PORTAL_LOGO, image(200, 201).pngSync()), invalid(/square/));
        await assert.rejects(processor.validate(PORTAL_LOGO, image(199).jpegSync()), invalid(/200/));
        await assert.rejects(processor.validate(PORTAL_FAVICON, image(31).pngSync()), invalid(/32/));
        await assert.rejects(processor.validate(PORTAL_FAVICON, image(15).icoSync()), invalid(/16/));
    });

    it('keeps the original logo and generates a separate 64 pixel PNG from PNG or JPEG', async () => {
        for (const bytes of [image(512).pngSync(), image(200).jpegSync()]) {
            const original = Buffer.from(bytes);
            const logo = await processor.validate(PORTAL_LOGO, bytes);
            const favicon = await processor.generateFavicon(logo);
            assert.deepEqual(logo.bytes, original);
            assert.equal(favicon.assetKey, PORTAL_FAVICON);
            assert.equal(favicon.extension, 'png');
            assert.equal(favicon.contentType, 'image/png');
            const {width, height, format} = await new Transformer(favicon.bytes).metadata();
            assert.deepEqual({width, height, format}, {width: 64, height: 64, format: 'png'});
        }
    });

    it('preserves transparent and opaque areas of a PNG logo in the favicon', async () => {
        const pixels = Buffer.alloc(256 * 256 * 4, 255);
        pixels.fill(0, 0, pixels.length / 2);
        const bytes = Transformer.fromRgbaPixels(pixels, 256, 256).pngSync();
        const logo = await processor.validate(PORTAL_LOGO, bytes);
        const favicon = await processor.generateFavicon(logo);
        const rgba = await new Transformer(favicon.bytes).rawPixels();
        assert.equal(rgba[3], 0);
        assert.equal(rgba[rgba.length - 1], 255);
    });

    it('rejects a favicon as the source for generation', async () => {
        const icon = await processor.validate(PORTAL_FAVICON, image(64).pngSync());
        await assert.rejects(processor.generateFavicon(icon), invalid(/portal logo/));
    });
});
