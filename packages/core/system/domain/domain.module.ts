// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {DynamicModule, Module} from '@nestjs/common';
import {CqrsModule} from '@nestjs/cqrs';
import {TypeOrmModule as NestJsTypeOrmModule} from '@nestjs/typeorm';
import {DbTarget, TypeOrmModule} from '@shared/typeorm';
import {DeleteSystemAssetHandler, UploadSystemAssetHandler} from './command';
import {GetSystemAssetHandler, GetSystemAssetVersionsHandler} from './query';
import {SystemAsset} from './model';
import {SystemAssetRepository} from './repository';
import {PIVOTAL_DB_READ_CONNECTION_NAME, PIVOTAL_DB_WRITE_CONNECTION_NAME} from './repository/pivotal-connection-name';
import {S3SystemAssetStorage, SystemAssetImageProcessor, SystemAssetService, SystemAssetStorageSettings} from './component';

@Module({})
export class SystemDomainModule {

    static forRootAsync(asyncOptions: SystemDomainModule.AsyncOptions): DynamicModule {
        return {
            module: SystemDomainModule,
            imports: [
                CqrsModule,
                ...(asyncOptions.imports ?? []),
                TypeOrmModule.forRootAsync({
                    connectionName: PIVOTAL_DB_WRITE_CONNECTION_NAME,
                    target: DbTarget.Write,
                    imports: asyncOptions.imports ?? [],
                    inject: asyncOptions.inject ?? [],
                    useFactory: asyncOptions.useFactory,
                }),
                TypeOrmModule.forRootAsync({
                    connectionName: PIVOTAL_DB_READ_CONNECTION_NAME,
                    target: DbTarget.Read,
                    imports: asyncOptions.imports ?? [],
                    inject: asyncOptions.inject ?? [],
                    useFactory: asyncOptions.useFactory,
                }),
                NestJsTypeOrmModule.forFeature([SystemAsset], PIVOTAL_DB_WRITE_CONNECTION_NAME),
                NestJsTypeOrmModule.forFeature([SystemAsset], PIVOTAL_DB_READ_CONNECTION_NAME),
            ],
            providers: [
                UploadSystemAssetHandler,
                DeleteSystemAssetHandler,
                GetSystemAssetHandler,
                GetSystemAssetVersionsHandler,
                SystemAssetRepository,
                SystemAssetService,
                SystemAssetImageProcessor,
                S3SystemAssetStorage,
                {
                    provide: SystemAssetStorageSettings,
                    inject: asyncOptions.inject ?? [],
                    useFactory: async (...args: any[]): Promise<SystemAssetStorageSettings> => {
                        const settings = await asyncOptions.useFactory(...args);
                        return settings.systemAssetStorageSettings();
                    },
                },
            ],
            exports: [SystemAssetRepository, S3SystemAssetStorage, SystemAssetImageProcessor, SystemAssetService],
        };
    }
}

export namespace SystemDomainModule {

    export interface RequiredSettings extends TypeOrmModule.RequiredSettings {
        systemAssetStorageSettings(): SystemAssetStorageSettings;
    }

    export type AsyncOptions = {
        imports?: any[];
        useFactory: (...args: any[]) => RequiredSettings | Promise<RequiredSettings>;
        inject?: any[];
    };
}
