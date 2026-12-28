// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable, Logger, ServiceUnavailableException} from '@nestjs/common';
import {SystemAssetKey, ValidatedAsset} from '../../model';
import {SystemAssetRepository} from '../../repository';
import {S3SystemAssetStorage} from './s3-system-asset-storage';

type AssetUpload = ValidatedAsset & {fileName: string};

@Injectable()
export class SystemAssetService {
    private readonly logger = new Logger(SystemAssetService.name);

    constructor(
        private readonly repository: SystemAssetRepository,
        private readonly storage: S3SystemAssetStorage,
    ) {}

    async saveMany(assets: readonly AssetUpload[], userId: string): Promise<void> {
        this.requireStorage();

        const uploaded = await Promise.all(
            assets.map(async asset => ({
                assetKey: asset.assetKey,
                fileName: asset.fileName,
                objectKey: await this.storage.upload(asset),
                contentType: asset.contentType,
                fileSize: String(asset.bytes.length),
            })),
        );

        const previousKeys = await this.repository.replaceMany(uploaded, userId);
        await this.cleanup(previousKeys);
    }

    async deleteMany(keys: readonly SystemAssetKey[]): Promise<void> {
        this.requireStorage();
        const previousKeys = await this.repository.deleteMany(keys);
        await this.cleanup(previousKeys);
    }

    async get(assetKey: SystemAssetKey): Promise<{bytes: Buffer; contentType: string} | null> {
        if (!this.storage.enabled) return null;
        try {
            const asset = await this.repository.findByAssetKey(assetKey);
            if (!asset) return null;
            const bytes = await this.storage.download(asset.objectKey);
            return {bytes, contentType: asset.contentType};
        } catch {
            this.logger.warn(`Could not load ${assetKey}. Using the default asset.`);
            return null;
        }
    }

    private requireStorage(): void {
        if (!this.storage.enabled) {
            throw new ServiceUnavailableException('System asset storage is disabled.');
        }
    }

    private async cleanup(keys: readonly string[]): Promise<void> {
        for (const key of keys) {
            try {
                await this.storage.delete(key);
            } catch {
                this.logger.warn(`Could not delete system asset object ${key}.`);
            }
        }
    }
}
