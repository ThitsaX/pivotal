// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { DynamicModule, Logger, MiddlewareConsumer, Module, NestModule, Provider, RequestMethod } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { GovernmentPayerDisplayNameStore, OutboundDomainModule, RedisClient } from '@core/outbound/domain';
import {
    ParticipantAccessKeyStore,
    ParticipantCertRepository,
    ParticipantDomainModule,
    ParticipantJwsPrivateKeyStore,
} from '@core/participant/domain';
import { AcceptQuoteTestDelay, AccessGuard, DfspCertificateGuard, JwtPolicy, ParticipantGovernmentPayerDisplayNameStore, ParticipantGroupVisibility, RequestLogMiddleware } from './component';
import { CentralRegistryController, CurrentFxRateController, DfspListController, SendMoneyController, TransferStatusController } from './controllers';
import { WebOutboundSettings } from './required.settings';
import { AccessKeyStore, PrivateKeyStore } from '@shared/security';
import { ParticipantSigningKeysCache } from "@core/participant/domain/component/store/participant-signing-keys-cache";

const REQUIRED_SETTINGS = Symbol('WebOutboundRequiredSettings');

@Module({})
export class WebOutboundModule implements NestModule {

    configure(consumer: MiddlewareConsumer): void {
        consumer.apply(RequestLogMiddleware).forRoutes({
            path: '*',
            method: RequestMethod.ALL,
        });
    }

    static forRoot(): DynamicModule {
        return WebOutboundModule.forRootAsync({
            useFactory: (): WebOutboundModule.RequiredSettings => new WebOutboundSettings(),
        });
    }

    static forRootAsync(asyncOptions: WebOutboundModule.AsyncOptions): DynamicModule {

        const participantDomainModule =
            ParticipantDomainModule.forRootAsync(
                {
                    imports: asyncOptions.imports ?? [],
                    inject: asyncOptions.inject ?? [],
                    useFactory: asyncOptions.useFactory,
                });

        const outboundDomainModule =
            OutboundDomainModule.forRootAsync(
                {
                    imports: [participantDomainModule, ...(asyncOptions.imports ?? [])],
                    providers: WebOutboundModule.createOutboundDomainProviders(),
                    useFactory: asyncOptions.useFactory,
                    inject: asyncOptions.inject ?? [],
                });

        return {
            module: WebOutboundModule,
            imports: [
                participantDomainModule,
                outboundDomainModule,
                ...(asyncOptions.imports ?? []),
            ],
            controllers: [
                SendMoneyController,
                DfspListController,
                CentralRegistryController,
                TransferStatusController,
                CurrentFxRateController,
            ],
            providers: [
                ...WebOutboundModule.createProviders(asyncOptions),
            ],
        };
    }

    private static createProviders(asyncOptions: WebOutboundModule.AsyncOptions): Provider[] {
        return [
            {
                provide: REQUIRED_SETTINGS,
                useFactory: asyncOptions.useFactory,
                inject: asyncOptions.inject ?? [],
            },
            {
                provide: ParticipantGroupVisibility,
                useFactory: (settings: WebOutboundModule.RequiredSettings): ParticipantGroupVisibility => settings.participantGroupVisibility(),
                inject: [REQUIRED_SETTINGS],
            },
            {
                provide: AccessKeyStore,
                useFactory: (cache: ParticipantSigningKeysCache): AccessKeyStore => {
                    return new ParticipantAccessKeyStore(cache);
                },
                inject: [ParticipantSigningKeysCache],
            },
            {
                provide: AccessGuard,
                useFactory: (
                    accessKeyStore: AccessKeyStore,
                    settings: WebOutboundModule.RequiredSettings,
                    reflector: Reflector,
                    redisClient: RedisClient,
                ): AccessGuard => {
                    return new AccessGuard(accessKeyStore, settings.jwtPolicy(), reflector, redisClient);
                },
                inject: [AccessKeyStore, REQUIRED_SETTINGS, Reflector, RedisClient],
            },
            {
                provide: DfspCertificateGuard,
                useFactory: (
                    certificates: ParticipantCertRepository,
                    settings: WebOutboundModule.RequiredSettings,
                    reflector: Reflector,
                ): DfspCertificateGuard => {
                    return new DfspCertificateGuard(
                        certificates, settings.dfspFacingMutualTlsMandatory(), reflector);
                },
                inject: [ParticipantCertRepository, REQUIRED_SETTINGS, Reflector],
            },
            {
                provide: AcceptQuoteTestDelay,
                useFactory: (settings: WebOutboundModule.RequiredSettings): AcceptQuoteTestDelay => {
                    const delay = settings.testAcceptQuoteDelay();

                    // Loud on purpose: this slows real responses and must never go unnoticed
                    // outside a test environment.
                    if (delay.enabled) {
                        new Logger(WebOutboundModule.name).warn(
                            `TEST accept-quote response delay is ON: ${delay.delayMs} ms for payer DFSPs `
                            + `[${delay.participantList.join(', ')}]. Never enable this in production.`,
                        );
                    }

                    return delay;
                },
                inject: [REQUIRED_SETTINGS],
            },
            RequestLogMiddleware,
        ];
    }

    private static createOutboundDomainProviders(): Provider[] {
        return [
            {
                provide: PrivateKeyStore,
                useFactory: (cache: ParticipantSigningKeysCache): PrivateKeyStore => {
                    return new ParticipantJwsPrivateKeyStore(cache);
                },
                inject: [ParticipantSigningKeysCache],
            },
            {
                provide: GovernmentPayerDisplayNameStore,
                useFactory: (cache: ParticipantSigningKeysCache): GovernmentPayerDisplayNameStore => {
                    return new ParticipantGovernmentPayerDisplayNameStore(cache);
                },
                inject: [ParticipantSigningKeysCache],
            },
        ];
    }
}

export namespace WebOutboundModule {

    export interface RequiredSettings
        extends ParticipantDomainModule.RequiredSettings,
            OutboundDomainModule.RequiredSettings {
        jwtPolicy(): JwtPolicy;
        participantGroupVisibility(): ParticipantGroupVisibility;

        /** Whether a caller may reach the DFSP-facing leg without a client certificate. */
        dfspFacingMutualTlsMandatory(): boolean;

        /** Test-only delay on the accept-quote response for listed payer DFSPs. */
        testAcceptQuoteDelay(): AcceptQuoteTestDelay;
    }

    export type AsyncOptions = {
        imports?: any[];
        useFactory: (...args: any[]) => RequiredSettings | Promise<RequiredSettings>;
        inject?: any[];
    };
}
