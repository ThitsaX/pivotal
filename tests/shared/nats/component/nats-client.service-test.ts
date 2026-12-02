import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
    NatsClientService,
    parseMaxReconnectAttempts,
    parseReconnectTimeWaitMs,
} from '../../../../packages/shared/nats/component/nats-client.service';

describe('parseMaxReconnectAttempts', () => {
    it('defaults to unlimited when unset or blank', () => {
        assert.equal(parseMaxReconnectAttempts(undefined), -1);
        assert.equal(parseMaxReconnectAttempts(''), -1);
        assert.equal(parseMaxReconnectAttempts('   '), -1);
    });

    it('accepts unlimited and positive caps used in deploy', () => {
        assert.equal(parseMaxReconnectAttempts('-1'), -1);
        assert.equal(parseMaxReconnectAttempts('30'), 30);
        assert.equal(parseMaxReconnectAttempts('40'), 40);
        assert.equal(parseMaxReconnectAttempts('0'), 0);
    });

    it('falls back to unlimited for invalid values', () => {
        assert.equal(parseMaxReconnectAttempts('abc'), -1);
        assert.equal(parseMaxReconnectAttempts('1.5'), -1);
        assert.equal(parseMaxReconnectAttempts('-2'), -1);
    });
});

describe('parseReconnectTimeWaitMs', () => {
    it('defaults to 2000 when unset or blank', () => {
        assert.equal(parseReconnectTimeWaitMs(undefined), 2000);
        assert.equal(parseReconnectTimeWaitMs(''), 2000);
        assert.equal(parseReconnectTimeWaitMs('   '), 2000);
    });

    it('accepts non-negative integers', () => {
        assert.equal(parseReconnectTimeWaitMs('0'), 0);
        assert.equal(parseReconnectTimeWaitMs('2000'), 2000);
        assert.equal(parseReconnectTimeWaitMs('10000'), 10000);
    });

    it('falls back to 2000 for invalid values', () => {
        assert.equal(parseReconnectTimeWaitMs('abc'), 2000);
        assert.equal(parseReconnectTimeWaitMs('-1'), 2000);
        assert.equal(parseReconnectTimeWaitMs('1.5'), 2000);
    });
});

describe('NatsClientService', () => {
    it('stays unconnected when NATS_URL is empty', async () => {
        const client = new NatsClientService('');
        await client.onModuleInit();
        assert.equal(client.isConnected, false);
        assert.throws(() => client.nc, /NATS connection is not established/);
    });
});
