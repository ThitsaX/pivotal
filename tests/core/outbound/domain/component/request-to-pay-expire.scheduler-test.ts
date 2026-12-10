import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {RequestToPayExpireScheduler} from '../../../../../packages/core/outbound/domain/component/request-to-pay-expire.scheduler';

function createScheduler(deps: {
    expireOpenPastExpiration?: (now: Date, limit: number) => Promise<number>;
    acquireLock?: (key: string, ttlMs: number) => Promise<string | undefined>;
    releaseLock?: (key: string, token: string) => Promise<void>;
    options?: ConstructorParameters<typeof RequestToPayExpireScheduler>[2];
}) {
    const released: Array<{key: string; token: string}> = [];

    const scheduler = new RequestToPayExpireScheduler(
        {
            async expireOpenPastExpiration(now: Date, limit: number): Promise<number> {
                if (deps.expireOpenPastExpiration != null) {
                    return deps.expireOpenPastExpiration(now, limit);
                }
                return 0;
            },
        } as never,
        {
            async acquireLock(key: string, ttlMs: number): Promise<string | undefined> {
                if (deps.acquireLock != null) {
                    return deps.acquireLock(key, ttlMs);
                }
                assert.equal(key, RequestToPayExpireScheduler.LOCK_KEY);
                assert.ok(ttlMs > 0);
                return 'lock-token';
            },
            async releaseLock(key: string, token: string): Promise<void> {
                released.push({key, token});
                if (deps.releaseLock != null) {
                    await deps.releaseLock(key, token);
                }
            },
        } as never,
        {
            enabled: false,
            intervalMs: 60_000,
            batchSize: 50,
            ...deps.options,
        },
    );

    return {
        scheduler,
        released,
    };
}

describe('RequestToPayExpireScheduler', () => {
    it('expireDue forwards batch size to the repository', async () => {
        let seenLimit: number | undefined;
        const {scheduler} = createScheduler({
            options: {batchSize: 50},
            async expireOpenPastExpiration(_now: Date, limit: number): Promise<number> {
                seenLimit = limit;
                return 3;
            },
        });

        const expired = await scheduler.expireDue(new Date('2026-12-08T00:00:00.000Z'));
        assert.equal(expired, 3);
        assert.equal(seenLimit, 50);
    });

    it('tick expires due rows when the Redis lock is acquired', async () => {
        let expireCalls = 0;
        const {scheduler, released} = createScheduler({
            options: {enabled: true, intervalMs: 60_000, batchSize: 25},
            async expireOpenPastExpiration(): Promise<number> {
                expireCalls += 1;
                return 2;
            },
            async acquireLock(): Promise<string | undefined> {
                return 'token-1';
            },
        });

        await (scheduler as unknown as {tick(): Promise<void>}).tick();

        assert.equal(expireCalls, 1);
        assert.deepEqual(released, [{key: RequestToPayExpireScheduler.LOCK_KEY, token: 'token-1'}]);
        scheduler.onModuleDestroy();
    });

    it('tick skips work when the Redis lock is not acquired', async () => {
        let expireCalls = 0;
        const {scheduler, released} = createScheduler({
            options: {enabled: true, intervalMs: 60_000},
            async expireOpenPastExpiration(): Promise<number> {
                expireCalls += 1;
                return 1;
            },
            async acquireLock(): Promise<string | undefined> {
                return undefined;
            },
        });

        await (scheduler as unknown as {tick(): Promise<void>}).tick();

        assert.equal(expireCalls, 0);
        assert.equal(released.length, 0);
        scheduler.onModuleDestroy();
    });

    it('tick still releases the lock when expire throws', async () => {
        const {scheduler, released} = createScheduler({
            options: {enabled: true, intervalMs: 60_000},
            async expireOpenPastExpiration(): Promise<number> {
                throw new Error('db down');
            },
            async acquireLock(): Promise<string | undefined> {
                return 'token-err';
            },
        });

        await (scheduler as unknown as {tick(): Promise<void>}).tick();

        assert.deepEqual(released, [{key: RequestToPayExpireScheduler.LOCK_KEY, token: 'token-err'}]);
        scheduler.onModuleDestroy();
    });

    it('does not start a timer when disabled', () => {
        const {scheduler} = createScheduler({
            options: {enabled: false},
        });

        scheduler.onModuleInit();
        assert.equal(
            (scheduler as unknown as {timer?: NodeJS.Timeout}).timer,
            undefined,
        );
    });
});
