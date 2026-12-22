// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {DynamicModule, Module} from '@nestjs/common';
import {TypeOrmModule as NestJsTypeOrmModule} from '@nestjs/typeorm';
import {DbTarget, TypeOrmModule} from '@shared/typeorm';
import {SystemAsset} from './model';
import {SystemAssetRepository} from './repository';
import {PIVOTAL_DB_READ_CONNECTION_NAME, PIVOTAL_DB_WRITE_CONNECTION_NAME} from './repository/pivotal-connection-name';

@Module({})
export class SystemDomainModule {

    static forRootAsync(asyncOptions: SystemDomainModule.AsyncOptions): DynamicModule {
        return {
            module: SystemDomainModule,
            imports: [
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
            providers: [SystemAssetRepository],
            exports: [SystemAssetRepository],
        };
    }
}

export namespace SystemDomainModule {

    export interface RequiredSettings extends TypeOrmModule.RequiredSettings {
    }

    export type AsyncOptions = {
        imports?: any[];
        useFactory: (...args: any[]) => RequiredSettings | Promise<RequiredSettings>;
        inject?: any[];
    };
}
