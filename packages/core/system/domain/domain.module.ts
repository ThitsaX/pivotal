// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Module} from '@nestjs/common';
import {TypeOrmModule} from '@nestjs/typeorm';
import {SystemAsset} from './model';
import {SystemAssetRepository} from './repository';
import {PIVOTAL_DB_READ_CONNECTION_NAME, PIVOTAL_DB_WRITE_CONNECTION_NAME} from './repository/pivotal-connection-name';

@Module({
    imports: [
        TypeOrmModule.forFeature([SystemAsset], PIVOTAL_DB_WRITE_CONNECTION_NAME),
        TypeOrmModule.forFeature([SystemAsset], PIVOTAL_DB_READ_CONNECTION_NAME),
    ],
    providers: [SystemAssetRepository],
    exports: [SystemAssetRepository],
})
export class SystemDomainModule {
}
