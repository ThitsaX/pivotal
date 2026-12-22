// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {DbTarget} from '@shared/typeorm';
import {Repository} from 'typeorm';
import {SystemAsset, SystemAssetKey} from '../model';
import {PIVOTAL_DB_READ_CONNECTION_NAME, PIVOTAL_DB_WRITE_CONNECTION_NAME} from './pivotal-connection-name';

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

    save(asset: SystemAsset): Promise<SystemAsset> {
        return this.writeRepository.save(asset);
    }
}
