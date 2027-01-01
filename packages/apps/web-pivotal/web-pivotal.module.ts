// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {DynamicModule, Module, Provider} from '@nestjs/common';
import {APP_GUARD} from '@nestjs/core';
import {AuditDomainModule, LiveStatsStore} from '@core/audit/domain';
import {AuthDomainModule} from '@core/auth/domain';
import {ParticipantDomainModule} from '@core/participant/domain';
import {SystemDomainModule} from '@core/system/domain';
import {
    AddFspCurrencyController,
    AddHubCurrencyController,
    AddHubSigningKeysController,
    AddSigningKeysController,
    AuditFspOptionsController,
    AuthController,
    DashboardAuditController,
    GenerateSigningKeyController,
    GovernmentPayerDisplayNameController,
    HealthController,
    DfspCertificateController,
    ListCentralLedgerParticipantsController,
    MeController,
    OnboardFspController,
    PermissionsAdminController,
    RolePresetsAdminController,
    RolesAdminController,
    SystemAssetsController,
    TransactionReportsAuditController,
    TransactionsAuditController,
    UpdateAccessKeyController,
    UpdateJwsPolicyController,
    UpsertEndpointController,
    UsersAdminController,
} from './controllers';
import {AUDIT_MAX_LIMIT} from './controllers/audit/audit.tokens';
import {JwtAuthGuard, PermissionsGuard} from './guards';
import {WebPivotalSettings} from './required.settings';

const REQUIRED_SETTINGS = Symbol('WebPivotalRequiredSettings');

@Module({})
export class WebPivotalModule {

    static forRoot(): DynamicModule {
        return WebPivotalModule.forRootAsync({
                                                 useFactory: (): WebPivotalModule.RequiredSettings => new WebPivotalSettings(),
                                             });
    }

    static forRootAsync(asyncOptions: WebPivotalModule.AsyncOptions): DynamicModule {
        return {
            module: WebPivotalModule,
            imports: [
                AuditDomainModule.forRootAsync({
                                                   imports: asyncOptions.imports ?? [],
                                                   inject: asyncOptions.inject ?? [],
                                                   useFactory: asyncOptions.useFactory,
                                               }),
                AuthDomainModule.forRootAsync({
                                                  imports: asyncOptions.imports ?? [],
                                                  inject: asyncOptions.inject ?? [],
                                                  useFactory: asyncOptions.useFactory,
                                              }),
                ParticipantDomainModule.forRootAsync({
                                                         imports: asyncOptions.imports ?? [],
                                                         inject: asyncOptions.inject ?? [],
                                                         useFactory: asyncOptions.useFactory,
                                                     }),
                SystemDomainModule.forRootAsync({
                                                    imports: asyncOptions.imports ?? [],
                                                    inject: asyncOptions.inject ?? [],
                                                    useFactory: asyncOptions.useFactory,
                                                }),
                ...(asyncOptions.imports ?? []),
            ],
            controllers: [
                AuthController,
                MeController,
                SystemAssetsController,
                HealthController,
                OnboardFspController,
                AddFspCurrencyController,
                AddHubCurrencyController,
                AddHubSigningKeysController,
                AddSigningKeysController,
                UpdateAccessKeyController,
                GovernmentPayerDisplayNameController,
                UpdateJwsPolicyController,
                DfspCertificateController,
                ListCentralLedgerParticipantsController,
                UpsertEndpointController,
                GenerateSigningKeyController,
                TransactionsAuditController,
                DashboardAuditController,
                TransactionReportsAuditController,
                AuditFspOptionsController,
                UsersAdminController,
                RolesAdminController,
                RolePresetsAdminController,
                PermissionsAdminController,
            ],
            providers: [
                JwtAuthGuard,
                PermissionsGuard,
                {
                    provide:  APP_GUARD,
                    useClass: JwtAuthGuard,
                },
                {
                    provide:  APP_GUARD,
                    useClass: PermissionsGuard,
                },
                ...WebPivotalModule.createProviders(asyncOptions),
            ],
        };
    }

    private static createProviders(asyncOptions: WebPivotalModule.AsyncOptions): Provider[] {
        return [
            {
                provide: REQUIRED_SETTINGS,
                useFactory: asyncOptions.useFactory,
                inject: asyncOptions.inject ?? [],
            },
            {
                provide: AUDIT_MAX_LIMIT,
                useFactory: (settings: WebPivotalModule.RequiredSettings): number => settings.auditMaxLimit(),
                inject: [REQUIRED_SETTINGS],
            },
            // Read-only access to the near-real-time dashboard counters (written by app-auditor).
            {
                provide: LiveStatsStore,
                useFactory: (settings: WebPivotalModule.RequiredSettings): LiveStatsStore =>
                    new LiveStatsStore(settings.redisUrl()),
                inject: [REQUIRED_SETTINGS],
            },
        ];
    }
}

export namespace WebPivotalModule {

    export interface RequiredSettings
        extends AuditDomainModule.RequiredSettings,
            AuthDomainModule.RequiredSettings,
            ParticipantDomainModule.RequiredSettings,
            SystemDomainModule.RequiredSettings {
        auditMaxLimit(): number;
        redisUrl(): string;
    }

    export type AsyncOptions = {
        imports?: any[];
        useFactory: (...args: any[]) => RequiredSettings | Promise<RequiredSettings>;
        inject?: any[];
    };
}
