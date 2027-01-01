// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {BadRequestException, Injectable} from '@nestjs/common';
import {Metadata, Transformer} from '@napi-rs/image';
import {SystemAssetFormats, SystemAssetKey, ValidatedAsset} from '../../model';

const rules: Record<SystemAssetKey, {
    label: string;
    minResolutionByFormat: Partial<Record<keyof typeof SystemAssetFormats, number>>;
    maxFileSizeBytes: number;
}> = {
    [SystemAssetKey.PORTAL_LOGO]: {
        label: 'Logo',
        minResolutionByFormat: {png: 200, jpeg: 200},
        maxFileSizeBytes: 1024 * 1024,
    },
    [SystemAssetKey.PORTAL_FAVICON]: {
        label: 'Favicon',
        minResolutionByFormat: {png: 32, ico: 16},
        maxFileSizeBytes: 256 * 1024,
    },
};

@Injectable()
export class SystemAssetImageProcessor {

    async validate(assetKey: SystemAssetKey, bytes: Buffer): Promise<ValidatedAsset> {
        if (!Object.values(SystemAssetKey).includes(assetKey)) {
            throw new BadRequestException('Unknown system asset key.');
        }
        const rule = rules[assetKey];
        if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
            throw new BadRequestException('An image file is required.');
        }
        if (bytes.length > rule.maxFileSizeBytes) {
            throw new BadRequestException(`${rule.label} must not exceed ${rule.maxFileSizeBytes / 1024} KB.`);
        }

        let metadata: Metadata;
        try {
            const image = new Transformer(bytes);
            // For ICO, the decoder selects one image. Keep the original multi-image file.
            metadata = await image.metadata();
        } catch {
            throw new BadRequestException('The image is invalid or corrupted.');
        }

        const {format, width, height} = metadata;
        const name = format as keyof typeof SystemAssetFormats;
        const minResolution = rule.minResolutionByFormat[name];
        if (minResolution === undefined) {
            const allowed = Object.keys(rule.minResolutionByFormat).map(key => key.toUpperCase()).join(' or ');
            throw new BadRequestException(`${rule.label} must be ${allowed}.`);
        }
        if (width !== height) {
            throw new BadRequestException(`${rule.label} must be square.`);
        }
        if (width < minResolution) {
            throw new BadRequestException(`${rule.label} must be at least ${minResolution} × ${minResolution} pixels.`);
        }

        return {assetKey, bytes, ...SystemAssetFormats[name]};
    }

    async generateFavicon(logo: ValidatedAsset): Promise<ValidatedAsset> {
        if (logo.assetKey !== SystemAssetKey.PORTAL_LOGO) {
            throw new BadRequestException('A portal logo is required to generate a favicon.');
        }
        const bytes = await new Transformer(logo.bytes).resize(64, 64).png();
        return {assetKey: SystemAssetKey.PORTAL_FAVICON, bytes, ...SystemAssetFormats.png};
    }
}
