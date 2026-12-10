// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {DynamicModule, Module} from '@nestjs/common';
import {CqrsModule} from '@nestjs/cqrs';
import {TypeOrmModule as NestJsTypeOrmModule} from '@nestjs/typeorm';
import {AuditProducerModule} from '@core/audit/producer';
import {PIVOTAL_DB_WRITE_CONNECTION_NAME} from '@core/audit/domain/repository';
import {ConnectorPublisherModule} from '@core/connector/publisher';
import {RequestToPay, RequestToPayRepository} from '@core/outbound/domain';
import {FspiopPubSubModule} from '@shared/fspiop';
import {
    HandleGetPartiesHandler,
    HandlePatchTransfersHandler,
    HandlePostQuotesHandler,
    HandlePostTransfersHandler,
    HandlePutTransactionRequestsErrorHandler,
    HandlePutTransactionRequestsHandler,
} from './command/payee';
import {
    HandlePostTransactionRequestsHandler,
    HandlePutPartiesErrorHandler,
    HandlePutPartiesHandler,
    HandlePutQuotesErrorHandler,
    HandlePutQuotesHandler,
    HandlePutTransfersErrorHandler,
    HandlePutTransfersHandler,
} from './command/payer';

const CommandHandlers = [
    HandleGetPartiesHandler,
    HandlePostQuotesHandler,
    HandlePostTransfersHandler,
    HandlePatchTransfersHandler,
    HandlePutPartiesHandler,
    HandlePutPartiesErrorHandler,
    HandlePutQuotesHandler,
    HandlePutQuotesErrorHandler,
    HandlePutTransfersHandler,
    HandlePutTransfersErrorHandler,
    HandlePostTransactionRequestsHandler,
    HandlePutTransactionRequestsHandler,
    HandlePutTransactionRequestsErrorHandler,
];

@Module({})
export class InboundDomainModule {

    static forRootAsync(asyncOptions: InboundDomainModule.AsyncOptions): DynamicModule {
        return {
            module: InboundDomainModule,
            imports: [
                CqrsModule,
                FspiopPubSubModule.forRootAsync({
                    imports: asyncOptions.imports ?? [],
                    inject: asyncOptions.inject ?? [],
                    useFactory: asyncOptions.useFactory,
                }),
                ConnectorPublisherModule.forRootAsync({
                    imports: asyncOptions.imports ?? [],
                    inject: asyncOptions.inject ?? [],
                    useFactory: asyncOptions.useFactory,
                }),
                AuditProducerModule.forRootAsync({
                    imports: asyncOptions.imports ?? [],
                    inject: asyncOptions.inject ?? [],
                    useFactory: asyncOptions.useFactory,
                }),
                NestJsTypeOrmModule.forFeature([RequestToPay], PIVOTAL_DB_WRITE_CONNECTION_NAME),
                ...(asyncOptions.imports ?? []),
            ],
            providers: [...CommandHandlers, RequestToPayRepository],
            exports: [CqrsModule],
        };
    }
}

export namespace InboundDomainModule {

    export interface RequiredSettings
        extends FspiopPubSubModule.RequiredSettings,
                ConnectorPublisherModule.RequiredSettings,
                AuditProducerModule.RequiredSettings {
    }

    export type AsyncOptions = {
        imports?: any[];
        useFactory: (...args: any[]) => RequiredSettings | Promise<RequiredSettings>;
        inject?: any[];
    };
}
