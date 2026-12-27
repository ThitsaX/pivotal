// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ReportDownloadSettings } from '@core/audit/domain';
import { SystemAssetStorageSettings } from '@core/system/domain';
import { CentralLedgerAxiosParams } from '@shared/central-ledger';
import { TypeOrmSettings } from '@shared/typeorm';
import { DfspCertificateIssuer } from '@core/participant/domain';
import { KeyProvider, VaultAuthMethod, VaultSettings } from '@shared/vault';
import type { WebPivotalModule } from './web-pivotal.module';

export class WebPivotalSettings implements WebPivotalModule.RequiredSettings {

    private static readonly DEFAULT_ACCESS_TOKEN_TTL_SECONDS = 900;       // 15 minutes

    private static readonly DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES = 30;

    private static readonly DEFAULT_SESSION_ABSOLUTE_TIMEOUT_HOURS = 12;

    private static readonly DEFAULT_BCRYPT_COST_FACTOR = 12;

    private static readonly DEFAULT_LOGIN_LOCKOUT_THRESHOLD = 5;

    private static readonly DEFAULT_LOGIN_LOCKOUT_MINUTES = 15;

    private static readonly DEFAULT_JWT_ISSUER = 'pivotal';

    private static readonly DEFAULT_AUDIT_MAX_LIMIT = 50_000;

    constructor(private readonly configService: ConfigService = new ConfigService()) {
        this.validateSessionTimeouts();
    }

    writeTypeOrmSettings(): TypeOrmSettings {
        return new TypeOrmSettings(
            this.readRequiredValue('DB_WRITE_HOST'),
            this.readPort('DB_WRITE_PORT'),
            this.readRequiredValue('DB_WRITE_USERNAME'),
            this.readRequiredValue('DB_WRITE_PASSWORD'),
            this.readRequiredValue('DB_WRITE_NAME'),
        );
    }

    readTypeOrmSettings(): TypeOrmSettings {
        return new TypeOrmSettings(
            this.readRequiredValue('DB_READ_HOST'),
            this.readPort('DB_READ_PORT'),
            this.readRequiredValue('DB_READ_USERNAME'),
            this.readRequiredValue('DB_READ_PASSWORD'),
            this.readRequiredValue('DB_READ_NAME'),
        );
    }

    /**
     * Optional. Where onboarding announces a newly provisioned signing tenant, so trust-manager
     * publishes its key to MCM within seconds rather than on the next reconcile. Absent means the
     * reconcile does it.
     */
    natsUrl(): string {
        return this.configService.get<string>('NATS_URL') ?? '';
    }

    centralLedgerUrl(): string {
        return this.readRequiredValue('CENTRAL_LEDGER_URL');
    }

    /** Redis URL for reading the near-real-time dashboard counters (written by app-auditor). */
    redisUrl(): string {
        return this.readRequiredValue('REDIS_URL');
    }

    centralLedgerAxiosParams(): CentralLedgerAxiosParams {
        const socketTimeoutMs = this.readPositiveInteger('CENTRAL_LEDGER_SOCKET_TIMEOUT_MS');
        const connectionTimeoutMs = this.readPositiveInteger('CENTRAL_LEDGER_CONNECTION_TIMEOUT_MS');

        return {
            socketTimeoutMs,
            connectionTimeoutMs,
        };
    }

    jwtSecret(): string {
        return this.readRequiredValue('PIVOTAL_IAM_JWT_SECRET');
    }

    jwtIssuer(): string {
        return this.readOptionalValue('PIVOTAL_IAM_JWT_ISSUER') ?? WebPivotalSettings.DEFAULT_JWT_ISSUER;
    }

    accessTokenTtlSeconds(): number {
        return this.readSessionPositiveInteger('PIVOTAL_IAM_ACCESS_TOKEN_TTL_SECONDS')
            ?? WebPivotalSettings.DEFAULT_ACCESS_TOKEN_TTL_SECONDS;
    }

    sessionIdleTimeoutMinutes(): number {
        return this.readSessionPositiveInteger('PIVOTAL_IAM_SESSION_IDLE_TIMEOUT_MINUTES')
            ?? WebPivotalSettings.DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES;
    }

    sessionAbsoluteTimeoutHours(): number {
        return this.readSessionPositiveInteger('PIVOTAL_IAM_SESSION_ABSOLUTE_TIMEOUT_HOURS')
            ?? WebPivotalSettings.DEFAULT_SESSION_ABSOLUTE_TIMEOUT_HOURS;
    }

    private validateSessionTimeouts(): void {
        const idleSeconds = this.sessionIdleTimeoutMinutes() * 60;
        if (idleSeconds <= this.accessTokenTtlSeconds()) {
            throw new Error('PIVOTAL_IAM_SESSION_IDLE_TIMEOUT_MINUTES must be longer than PIVOTAL_IAM_ACCESS_TOKEN_TTL_SECONDS.');
        }
        if (this.sessionAbsoluteTimeoutHours() * 3600 < idleSeconds) {
            throw new Error('PIVOTAL_IAM_SESSION_ABSOLUTE_TIMEOUT_HOURS must not be shorter than PIVOTAL_IAM_SESSION_IDLE_TIMEOUT_MINUTES.');
        }
    }

    private readSessionPositiveInteger(name: string): number | undefined {
        const value = this.configService.get<string>(name);
        if (value == null) {
            return undefined;
        }
        const parsed = Number(value);
        if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > Number.MAX_SAFE_INTEGER / 3_600_000) {
            throw new Error(`Invalid environment variable ${name}: expected a positive integer within the supported duration range.`);
        }
        return parsed;
    }

    bcryptCostFactor(): number {
        return this.readOptionalPositiveInteger('PIVOTAL_IAM_BCRYPT_COST_FACTOR')
            ?? WebPivotalSettings.DEFAULT_BCRYPT_COST_FACTOR;
    }

    loginLockoutThreshold(): number {
        return this.readOptionalPositiveInteger('PIVOTAL_IAM_LOGIN_LOCKOUT_THRESHOLD')
            ?? WebPivotalSettings.DEFAULT_LOGIN_LOCKOUT_THRESHOLD;
    }

    loginLockoutDurationMinutes(): number {
        return this.readOptionalPositiveInteger('PIVOTAL_IAM_LOGIN_LOCKOUT_MINUTES')
            ?? WebPivotalSettings.DEFAULT_LOGIN_LOCKOUT_MINUTES;
    }

    adminSeedEmail(): string {
        return this.readRequiredValue('PIVOTAL_IAM_ADMIN_SEED_EMAIL');
    }

    adminSeedTempPassword(): string {
        return this.readRequiredValue('PIVOTAL_IAM_ADMIN_SEED_TEMP_PASSWORD');
    }

    corsAllowedOrigins(): string[] {
        const raw = this.readOptionalValue('PIVOTAL_IAM_CORS_ALLOWED_ORIGINS');

        if (raw == null) {
            return [];
        }

        return raw.split(',').map((origin) => origin.trim()).filter((origin) => origin.length > 0);
    }

    /**
     * `AUDIT_MAX_RESULT_ROWS` — cap on the rows the Find Transactions query scans, counts,
     * and returns. Defaults to 50,000 and cannot be raised above that value via env.
     */
    auditMaxLimit(): number {
        return Math.min(
            this.readPositiveInteger('AUDIT_MAX_RESULT_ROWS') ?? WebPivotalSettings.DEFAULT_AUDIT_MAX_LIMIT,
            WebPivotalSettings.DEFAULT_AUDIT_MAX_LIMIT,
        );
    }

    reportDownloadSettings(): ReportDownloadSettings {
        return new ReportDownloadSettings(
            this.readOptionalBoolean('REPORT_DOWNLOAD_WORKER_ENABLED') ?? false,
            this.readOptionalPositiveInteger('REPORT_DOWNLOAD_POLL_INTERVAL_MS') ?? 5000,
            this.readOptionalPositiveInteger('REPORT_DOWNLOAD_PAGE_SIZE') ?? 50000,
            this.readOptionalPositiveInteger('REPORT_DOWNLOAD_MAX_ROWS_PER_FILE') ?? ReportDownloadSettings.MAX_DOWNLOAD_ROWS,
            this.readOptionalPositiveInteger('REPORT_DOWNLOAD_MAX_ZIP_FILES') ?? 1,
            this.readOptionalPositiveInteger('REPORT_DOWNLOAD_MAX_CONCURRENT') ?? 3,
            this.readOptionalPositiveInteger('REPORT_DOWNLOAD_STALE_RUNNING_TTL_MS') ?? 20 * 60 * 1000,
            this.readOptionalBoolean('REPORT_S3_ENABLED') ?? false,
            this.readOptionalValue('REPORT_S3_BUCKET') ?? '',
            this.readOptionalValue('REPORT_S3_REGION') ?? 'us-east-1',
            this.readOptionalValue('REPORT_S3_ACCESS_KEY_ID') ?? '',
            this.readOptionalValue('REPORT_S3_SECRET_ACCESS_KEY') ?? '',
            this.readOptionalValue('REPORT_S3_ENDPOINT') ?? '',
            this.readOptionalBoolean('REPORT_S3_FORCE_PATH_STYLE') ?? false,
            this.readOptionalValue('REPORT_S3_PREFIX') ?? 'reports/',
            this.readOptionalPositiveInteger('REPORT_S3_PRESIGNED_URL_TTL_SECONDS') ?? 900,
        );
    }

    systemAssetStorageSettings(): SystemAssetStorageSettings {
        const s3 = this.reportDownloadSettings();
        const storage = new SystemAssetStorageSettings(
            s3.s3Enabled,
            s3.s3Bucket.trim(),
            {
                region: s3.s3Region,
                forcePathStyle: s3.s3ForcePathStyle,
                endpoint: s3.s3Endpoint.trim() || undefined,
                credentials: s3.s3AccessKeyId.trim() && s3.s3SecretAccessKey.trim()
                    ? {accessKeyId: s3.s3AccessKeyId, secretAccessKey: s3.s3SecretAccessKey}
                    : undefined,
            },
            this.readOptionalValue('SYSTEM_ASSET_S3_PREFIX'),
        );
        return this.checkAssetPrefix(storage, s3.s3Prefix);
    }

    private checkAssetPrefix(storage: SystemAssetStorageSettings, reports: string): SystemAssetStorageSettings {
        const reportPrefix = reports.trim().replace(/\/+$/, '') + '/';
        if (storage.enabled && storage.prefix.startsWith(reportPrefix)) {
            new Logger(WebPivotalSettings.name).warn(
                'Portal asset storage disabled because SYSTEM_ASSET_S3_PREFIX matches or falls under REPORT_S3_PREFIX. ' +
                'Choose a separate asset prefix. Report storage is unchanged.',
            );
            return new SystemAssetStorageSettings(false, storage.bucket, storage.clientOptions, storage.prefix);
        }
        return storage;
    }

    private readRequiredValue(name: string): string {
        const value = this.configService.get<string>(name);

        if (value == null || value.trim().length === 0) {
            throw new Error(`Missing required environment variable: ${name}`);
        }

        return value;
    }

    private readOptionalValue(name: string): string | undefined {
        const value = this.configService.get<string>(name);

        if (value == null || value.trim().length === 0) {
            return undefined;
        }

        return value;
    }

    private readPort(name: string): number {
        const value = this.readRequiredValue(name);

        const parsed = Number(value);

        if (!Number.isInteger(parsed) || parsed <= 0) {
            throw new Error(`Invalid environment variable ${name}: expected a positive integer.`);
        }

        return parsed;
    }

    private readPositiveInteger(name: string): number | undefined {
        const value = this.configService.get<string>(name);

        if (value == null) {
            return undefined;
        }

        const parsed = Number(value);

        if (!Number.isInteger(parsed) || parsed <= 0) {
            return undefined;
        }

        return parsed;
    }

    private readOptionalPositiveInteger(name: string): number | undefined {
        return this.readPositiveInteger(name);
    }

    private readOptionalBoolean(name: string): boolean | undefined {
        const value = this.readOptionalValue(name);

        if (value == null) {
            return undefined;
        }

        const normalized = value.toLowerCase();

        if (['true', '1', 'yes'].includes(normalized)) {
            return true;
        }

        if (['false', '0', 'no'].includes(normalized)) {
            return false;
        }

        throw new Error(`Invalid environment variable ${name}: expected true/false.`);
    }

    /**
     * Which key profile onboarding creates keys under. Unset or `none` creates none: a deployment
     * that has not turned on JWS onboards DFSPs without a Hub-facing signing key. An unrecognised
     * value throws rather than defaulting — a typo must not decide where private keys live.
     */
    keyProvider(): KeyProvider {
        const keyProvider = KeyProvider.parse(
            this.configService.get<string>('KEY_PROVIDER'), KeyProvider.None);

        // Said once at startup, because this service cannot tell whether the deployment signs:
        // FSPIOP_USE_JWS belongs to web-outbound. Where it does, onboarding without a key profile
        // leaves each new DFSP unable to sign, and this line is the only trace of why.
        if (keyProvider === KeyProvider.None && !WebPivotalSettings.unsetKeyProviderLogged) {
            WebPivotalSettings.unsetKeyProviderLogged = true;
            new Logger(WebPivotalSettings.name).warn(
                'KEY_PROVIDER is not set: DFSPs are onboarded without a Hub-facing signing key. Set it '
                + 'to vault-kv or pkcs11, matching web-outbound, if this deployment signs.');
        }

        return keyProvider;
    }

    private static unsetKeyProviderLogged = false;

    /**
     * Where key records are read from, under `KEY_PROVIDER=pkcs11`.
     *
     * A custodian's provisioning script writes each tenant's key reference and public key here
     * before onboarding. This service only reads them: it holds no HSM credential and never
     * reaches the device.
     */
    keyRefPathPrefix(): string {
        return this.configService.get<string>('KEY_REF_PATH') ?? 'pivotal/keyref';
    }

    /**
     * The DFSP-facing CA, when this deployment is one.
     *
     * Absent mount means the deployment issues no DFSP certificates and the enrollment paths report
     * that plainly. The role's own TTL applies unless one is given here, so validity stays defined
     * in one place — Vault — rather than drifting between the CA and its caller.
     */
    dfspCertIssuerSettings(): DfspCertificateIssuer.Settings {
        return {
            mount: this.readOptionalValue('DFSP_CERT_PKI_MOUNT') ?? '',
            role: this.readOptionalValue('DFSP_CERT_PKI_ROLE') ?? 'dfsp-client',
            ttl: this.readOptionalValue('DFSP_CERT_TTL'),
        };
    }

    vaultSettings(): VaultSettings {
        return new VaultSettings(
            this.configService.get<string>('VAULT_ADDRESS') ?? '',
            this.configService.get<string>('VAULT_ROLE') ?? '',
            this.configService.get<string>('VAULT_KUBERNETES_AUTH_PATH') ?? 'kubernetes',
            this.configService.get<string>('VAULT_KV_MOUNT') ?? 'secret',
            this.configService.get<string>('VAULT_JWS_KEY_PATH_PREFIX') ?? 'pivotal/jwskey',
            this.configService.get<string>('VAULT_SERVICE_ACCOUNT_TOKEN_PATH')
            ?? VaultSettings.DEFAULT_SERVICE_ACCOUNT_TOKEN_PATH,
            10_000,
            this.readVaultAuthMethod(),
            this.configService.get<string>('VAULT_TOKEN') ?? '',
        );
    }

    /**
     * How this workload authenticates to Vault. Defaults to Kubernetes ServiceAccount auth; the
     * token method exists only so a Vault running outside Kubernetes can be reached during local
     * development, where there is no kubelet to project a ServiceAccount token.
     */
    private readVaultAuthMethod(): VaultAuthMethod {
        const value = this.configService.get<string>('VAULT_AUTH_METHOD');

        if (value == null || value.trim().length === 0) {
            return VaultAuthMethod.Kubernetes;
        }

        const normalized = value.trim().toLowerCase();

        if (normalized !== VaultAuthMethod.Kubernetes && normalized !== VaultAuthMethod.Token) {
            throw new Error(
                `Invalid VAULT_AUTH_METHOD: '${value}'. Expected `
                + `${VaultAuthMethod.Kubernetes} or ${VaultAuthMethod.Token}.`,
            );
        }

        return normalized as VaultAuthMethod;
    }

}
