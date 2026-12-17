// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {ConfigService} from '@nestjs/config';
import {WebOutboundSettings} from '../../../packages/apps/web-outbound/required.settings';
import {ApiType} from '../../../packages/shared/iso20022/api-type';

const BASE_ENV: Record<string, string> = {
    API_TYPE: 'fspiop',
    FSPIOP_TRANSFORM_VALIDATE_TARGET: 'false',
    REDIS_URL: 'redis://localhost:6379',
    REDIS_CACHE_ITEM_TIMEOUT_MS: '900000',
    FSPIOP_SWITCH_ID: 'hub',
    FSPIOP_PARTIES_URL: 'http://parties',
    FSPIOP_QUOTES_URL: 'http://quotes',
    FSPIOP_TRANSFERS_URL: 'http://transfers',
    FSPIOP_USE_JWS: 'false',
    FSPIOP_USE_MUTUAL_TLS: 'false',
    FSPIOP_TLS_VERIFY_SERVER_CERT: 'false',
    FSPIOP_TLS_VERIFY_DOMAIN: 'false',
    PREFIX_ORACLE_ENDPOINT: 'http://prefix-oracle',
    PREFIX_ORACLE_CACHE_TTL_MS: '180000',
};

function settings(overrides: Record<string, string | undefined> = {}): WebOutboundSettings {
    return new WebOutboundSettings(new ConfigService({...BASE_ENV, ...overrides}));
}

describe('WebOutboundSettings participant group visibility', () => {
    const valid = {
        PARTICIPANT_GROUPS: 'fut:qaTestDfsp1,qaTestDfsp2;cug:testing123',
        PARTICIPANT_GROUP_DEFAULT: 'live',
        PARTICIPANT_GROUP_VISIBILITY: 'fut:live,cug,fut;cug:live,cug',
    };
    const list = [{fspId: 'DemoDFSP1'}, {fspId: 'qaTestDfsp1'}, {fspId: 'testing123'}];

    it('reads the configured groups and visibility', () => {
        const policy = settings(valid).participantGroupVisibility();
        assert.deepEqual(policy.filter(list), [list[0]]);
        assert.deepEqual(policy.filter(list, 'qaTestDfsp1'), list);
        assert.deepEqual(policy.filter(list, 'testing123'), [list[0], list[2]]);
    });
});

describe('WebOutboundSettings payer fee validation', () => {
    it('disables mandatory payer fees by default', () => {
        const outboundSettings = settings().outboundSettings();

        assert.equal(outboundSettings.checkPayerFeeAsMandatory, false);
    });

    it('reads the mandatory flag', () => {
        const outboundSettings = settings({
            CHECK_PAYER_FEE_AS_MANDATORY: 'true',
        }).outboundSettings();

        assert.equal(outboundSettings.checkPayerFeeAsMandatory, true);
    });

    it('rejects an invalid mandatory flag instead of silently disabling validation', () => {
        assert.throws(
            () => settings({CHECK_PAYER_FEE_AS_MANDATORY: 'ture'}).outboundSettings(),
            /Invalid environment variable CHECK_PAYER_FEE_AS_MANDATORY/,
        );
    });

    it('requires to.fspId by default', () => {
        const outboundSettings = settings().outboundSettings();
        assert.equal(outboundSettings.postSendmoneyPayeeFspIdRequired, true);
    });

    it('allows making to.fspId optional via env', () => {
        const outboundSettings = settings({
            POST_SENDMONEY_PAYEE_FSPID_REQUIRED: 'false',
        }).outboundSettings();
        assert.equal(outboundSettings.postSendmoneyPayeeFspIdRequired, false);
    });
    
    it('rejects an invalid payee fspId required flag', () => {
        assert.throws(
            () => settings({POST_SENDMONEY_PAYEE_FSPID_REQUIRED: 'ture'}).outboundSettings(),
            /Invalid environment variable POST_SENDMONEY_PAYEE_FSPID_REQUIRED/,
        );
    });

    it('disables to.idType-by-subScenario validation by default', () => {
        const outboundSettings = settings().outboundSettings();

        assert.equal(outboundSettings.validateToIdTypeBySubScenario, false);
    });

    it('reads VALIDATE_TO_IDTYPE_BY_SUBSCENARIO', () => {
        const outboundSettings = settings({
            VALIDATE_TO_IDTYPE_BY_SUBSCENARIO: 'true',
        }).outboundSettings();

        assert.equal(outboundSettings.validateToIdTypeBySubScenario, true);
    });

    it('rejects an invalid VALIDATE_TO_IDTYPE_BY_SUBSCENARIO flag', () => {
        assert.throws(
            () => settings({VALIDATE_TO_IDTYPE_BY_SUBSCENARIO: 'ture'}).outboundSettings(),
            /Invalid environment variable VALIDATE_TO_IDTYPE_BY_SUBSCENARIO/,
        );
    });

    it('reads an explicit FSPIOP Hub API type', () => {
        const outboundSettings = settings().outboundSettings();

        assert.equal(outboundSettings.fspiopSettings.apiType, ApiType.FSPIOP);
    });

    it('reads ISO 20022 Hub API type from env', () => {
        const outboundSettings = settings({API_TYPE: 'iso20022'}).outboundSettings();

        assert.equal(outboundSettings.fspiopSettings.apiType, ApiType.ISO20022);
    });

    for (const name of ['API_TYPE', 'FSPIOP_TRANSFORM_VALIDATE_TARGET']) {
        it(`requires ${name} instead of using a default`, () => {
            for (const value of [undefined, '', '   ']) {
                assert.throws(
                    () => settings({[name]: value}).outboundSettings(),
                    new RegExp(`Missing required environment variable: ${name}`),
                );
            }
        });
    }

    it('rejects an unsupported Hub API type', () => {
        assert.throws(
            () => settings({API_TYPE: 'xml'}).outboundSettings(),
            /Invalid API_TYPE/,
        );
    });

    it('passes the ISO target validation flag into runtime settings', () => {
        assert.equal(settings().outboundSettings().fspiopSettings.validateTarget, false);
        assert.equal(settings({FSPIOP_TRANSFORM_VALIDATE_TARGET: 'true'}).outboundSettings().fspiopSettings.validateTarget, true);
        assert.throws(
            () => settings({FSPIOP_TRANSFORM_VALIDATE_TARGET: 'ture'}).outboundSettings(),
            /FSPIOP_TRANSFORM_VALIDATE_TARGET.*boolean/,
        );
    });

    it('defaults suspicious transaction monitoring to documented examples', () => {
        const outboundSettings = settings().outboundSettings();

        assert.equal(outboundSettings.suspiciousTxnMonitoringEnabled, true);
        assert.equal(outboundSettings.suspiciousTxnWindowMinutes, 3);
        assert.equal(outboundSettings.suspiciousTxnThreshold, 10);
        assert.equal(outboundSettings.suspiciousTxnWindowMs, 180_000);
        assert.deepEqual(outboundSettings.suspiciousTxnMatchingFields, [
            'payerFspId',
            'payerIdValue',
            'payeeFspId',
            'payeeIdValue',
            'amount',
        ]);
    });

    it('reads suspicious transaction monitoring env overrides', () => {
        const outboundSettings = settings({
            SUSPICIOUS_TRANSACTION_MONITORING_ENABLED: 'false',
            SUSPICIOUS_TRANSACTION_MONITORING_DURATION_MINUTES: '5',
            SUSPICIOUS_TRANSACTION_THRESHOLD: '20',
            SUSPICIOUS_TRANSACTION_MATCHING_FIELDS: 'payerIdValue,amount,currency',
        }).outboundSettings();

        assert.equal(outboundSettings.suspiciousTxnMonitoringEnabled, false);
        assert.equal(outboundSettings.suspiciousTxnWindowMinutes, 5);
        assert.equal(outboundSettings.suspiciousTxnThreshold, 20);
        assert.equal(outboundSettings.suspiciousTxnWindowMs, 300_000);
        assert.deepEqual(outboundSettings.suspiciousTxnMatchingFields, [
            'payerIdValue',
            'amount',
            'currency',
        ]);
    });

    it('rejects invalid suspicious transaction matching fields', () => {
        assert.throws(
            () => settings({
                SUSPICIOUS_TRANSACTION_MATCHING_FIELDS: 'payerFspId,notAField',
            }).outboundSettings(),
            /Invalid SUSPICIOUS_TRANSACTION_MATCHING_FIELDS value 'notAField'/,
        );
    });
});

describe('WebOutboundSettings Catalyst current FX rate client', () => {
    it('uses the local Catalyst defaults when settings are omitted', () => {
        const outboundSettings = settings().outboundSettings();

        assert.equal(outboundSettings.catalystUrl, 'http://localhost:4000');
        assert.deepEqual(outboundSettings.catalystAxiosParams, {
            socketTimeoutMs: undefined,
            connectionTimeoutMs: undefined,
        });
    });

    it('reads the Catalyst URL and timeout settings', () => {
        const outboundSettings = settings({
            CATALYST_URL: 'http://catalyst:8080',
            CATALYST_SOCKET_TIMEOUT_MS: '7000',
            CATALYST_CONNECTION_TIMEOUT_MS: '3000',
        }).outboundSettings();

        assert.equal(outboundSettings.catalystUrl, 'http://catalyst:8080');
        assert.deepEqual(outboundSettings.catalystAxiosParams, {
            socketTimeoutMs: 7000,
            connectionTimeoutMs: 3000,
        });
    });
});



describe('WebOutboundSettings Hub access token', () => {
    const OAUTH = {
        FSPIOP_OAUTH_TOKEN_URL: 'https://idp.example/token',
        FSPIOP_OAUTH_CLIENT_ID: 'pivotal',
        FSPIOP_OAUTH_CLIENT_SECRET: 'secret',
    };

    it('leaves the token off when none of the settings are given', () => {
        assert.equal(settings().outboundSettings().hubAccessToken, undefined);
    });

    it('reads all three settings', () => {
        const token = settings({...OAUTH, FSPIOP_SOCKET_TIMEOUT_MS: '5000'}).outboundSettings().hubAccessToken;

        assert.deepEqual(token, {
            tokenUrl: 'https://idp.example/token',
            clientId: 'pivotal',
            clientSecret: 'secret',
            timeoutMs: 5000,
        });
    });

    it('refuses a partial set instead of silently sending no token', () => {
        const {FSPIOP_OAUTH_CLIENT_SECRET: _omitted, ...partial} = OAUTH;

        assert.throws(() => settings(partial).outboundSettings(), /must be set together/);
    });
});

describe('WebOutboundSettings key provider', () => {

    it('holds no keys when KEY_PROVIDER is unset or empty and signing is off', () => {
        assert.equal(settings().keyProvider(), 'none');
        assert.equal(settings({KEY_PROVIDER: ''}).keyProvider(), 'none');
    });

    it('refuses to sign without a key provider', () => {
        // An unset value used to mean plaintext keys in MySQL; signing must not inherit that.
        assert.throws(
            () => settings({FSPIOP_USE_JWS: 'true'}).keyProvider(),
            /FSPIOP_USE_JWS is true but KEY_PROVIDER is not set/);
    });

    it('refuses to sign through the HSM without its own crypto user', () => {
        assert.throws(
            () => settings({FSPIOP_USE_JWS: 'true', KEY_PROVIDER: 'pkcs11'}).keyProvider(),
            /Set HSM_CRED_PATH/);
    });

    it('accepts a signing profile', () => {
        assert.equal(settings({FSPIOP_USE_JWS: 'true', KEY_PROVIDER: 'vault-kv'}).keyProvider(), 'vault-kv');
        assert.equal(
            settings({FSPIOP_USE_JWS: 'true', KEY_PROVIDER: 'pkcs11', HSM_CRED_PATH: 'pivotal/hsmcred/web-outbound'})
                .keyProvider(),
            'pkcs11');
    });
});

describe('WebOutboundSettings test accept-quote delay', () => {
    it('is off when unset', () => {
        assert.equal(settings().testAcceptQuoteDelay().enabled, false);
    });

    it('reads the delay and the participant list', () => {
        const delay = settings({
            TEST_ACCEPT_QUOTE_DELAY_MS: '30000',
            TEST_ACCEPT_QUOTE_DELAY_PARTICIPANTS: 'dfsp1, DFSP2',
        }).testAcceptQuoteDelay();

        assert.equal(delay.enabled, true);
        assert.equal(delay.delayMs, 30000);
        assert.deepEqual(delay.participantList, ['dfsp1', 'dfsp2']);
    });

    it('stays off with a delay but no participants', () => {
        assert.equal(settings({TEST_ACCEPT_QUOTE_DELAY_MS: '30000'}).testAcceptQuoteDelay().enabled, false);
    });

    it('fails startup on a malformed delay instead of reading it as off', () => {
        assert.throws(
            () => settings({TEST_ACCEPT_QUOTE_DELAY_MS: '30s'}).testAcceptQuoteDelay(),
            /Invalid environment variable TEST_ACCEPT_QUOTE_DELAY_MS/);
    });

    it('fails startup on a delay above the cap', () => {
        assert.throws(
            () => settings({TEST_ACCEPT_QUOTE_DELAY_MS: '300000'}).testAcceptQuoteDelay(),
            /Invalid environment variable TEST_ACCEPT_QUOTE_DELAY_MS: must not exceed 120000 ms/);
    });
});
