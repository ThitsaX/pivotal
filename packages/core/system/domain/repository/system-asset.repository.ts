// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {DbTarget} from '@shared/typeorm';
import {In, Repository} from 'typeorm';
import {SystemAsset, SystemAssetKey} from '../model';
import {PIVOTAL_DB_READ_CONNECTION_NAME, PIVOTAL_DB_WRITE_CONNECTION_NAME} from './pivotal-connection-name';

export type AssetReplacement = Pick<SystemAsset, 'assetKey' | 'fileName' | 'objectKey' | 'contentType' | 'fileSize'>;

@Injectable()
export class SystemAssetRepository {

    constructor(
        @InjectRepository(SystemAsset, PIVOTAL_DB_WRITE_CONNECTION_NAME)
        private readonly writeRepository: Repository<SystemAsset>,
        @InjectRepository(SystemAsset, PIVOTAL_DB_READ_CONNECTION_NAME)
        private readonly readRepository: Repository<SystemAsset>,
    ) {
    }

    findByAssetKey(assetKey: SystemAssetKey, target: DbTarget = DbTarget.Read): Promise<SystemAsset | null> {
        const repository = target === DbTarget.Write ? this.writeRepository : this.readRepository;
        return repository.findOne({where: {assetKey}});
    }

    // A refresh immediately after replacement must see the committed object keys.
    findByAssetKeys(keys: readonly SystemAssetKey[]): Promise<Pick<SystemAsset, 'assetKey' | 'objectKey'>[]> {
        return this.writeRepository.find({
            select: {assetKey: true, objectKey: true},
            where: {assetKey: In(keys)},
        });
    }

    async replaceMany(assets: readonly AssetReplacement[], userId: string): Promise<string[]> {
        return this.writeRepository.manager.transaction(async em => {
            const previousKeys: string[] = [];
            for (const asset of assets) {
                const current = await em.findOne(SystemAsset, {where: {assetKey: asset.assetKey}});
                if (current && current.objectKey !== asset.objectKey) {
                    previousKeys.push(current.objectKey);
                }

                const row = em.create(SystemAsset, {
                    ...current,
                    ...asset,
                    createdBy: current?.createdBy ?? userId,
                    updatedBy: userId,
                });
                await em.save(row);
            }
            return previousKeys;
        });
    }

    async deleteMany(assetKeys: readonly SystemAssetKey[]): Promise<string[]> {
        return this.writeRepository.manager.transaction(async em => {
            const previousKeys: string[] = [];
            for (const assetKey of assetKeys) {
                const current = await em.findOne(SystemAsset, {where: {assetKey}});
                if (current) {
                    await em.delete(SystemAsset, current.id);
                    previousKeys.push(current.objectKey);
                }
            }
            return previousKeys;
        });
    }
}
