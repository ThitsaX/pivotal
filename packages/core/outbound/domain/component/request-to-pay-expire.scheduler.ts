// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Logger, OnModuleDestroy, OnModuleInit} from '@nestjs/common';
import {RedisClient} from './redis-client';
import {RequestToPayRepository} from './request-to-pay.repository';

/**
 * Periodically expires OPEN request-to-pay rows whose expiration has passed.
 *
 * Matches the codebase's in-process scheduler convention (`setInterval` + Redis lock),
 * same idea as audit rollup / trust sync schedulers. Lazy expire on API paths remains;
 * this job only fills the gap when nobody calls those APIs.
 *
 * Multi-replica: every web-outbound replica's timer fires; Redis SET NX ensures one
 * replica runs each tick. Missed ticks are safe — the next run re-selects still-OPEN rows.
 */
export class RequestToPayExpireScheduler implements OnModuleInit, OnModuleDestroy {

    static readonly LOCK_KEY = 'rtp:expire';
    private static readonly DEFAULT_INTERVAL_MS = 5 * 60 * 1000;
    private static readonly DEFAULT_BATCH_SIZE = 200;
    private static readonly LOCK_TTL_BUFFER_MS = 30_000;

    private readonly logger = new Logger(RequestToPayExpireScheduler.name);
    private readonly intervalMs: number;
    private readonly batchSize: number;
    private readonly enabled: boolean;

    private timer: NodeJS.Timeout | undefined;
    private running = false;

    constructor(
        private readonly requestRepository: RequestToPayRepository,
        private readonly redisClient: RedisClient,
        options: RequestToPayExpireScheduler.Options = {},
    ) {
        this.enabled = options.enabled ?? true;
        this.intervalMs = options.intervalMs ?? RequestToPayExpireScheduler.DEFAULT_INTERVAL_MS;
        this.batchSize = options.batchSize ?? RequestToPayExpireScheduler.DEFAULT_BATCH_SIZE;

        if (this.intervalMs <= 0) {
            throw new Error('RTP expire intervalMs must be a positive number.');
        }
        if (this.batchSize <= 0) {
            throw new Error('RTP expire batchSize must be a positive number.');
        }
    }

    onModuleInit(): void {
        if (!this.enabled) {
            this.logger.log('Request-to-pay expire scheduler is disabled.');
            return;
        }

        this.timer = setInterval(() => void this.tick(), this.intervalMs);
        this.logger.log(
            `Request-to-pay expire scheduled every ${Math.round(this.intervalMs / 1000)}s `
            + `(batch=${this.batchSize}).`,
        );
        void this.tick();
    }

    onModuleDestroy(): void {
        if (this.timer != null) {
            clearInterval(this.timer);
            this.timer = undefined;
        }
    }

    /** Exposed for tests and operator-triggered runs. */
    async expireDue(now: Date = new Date()): Promise<number> {
        return this.requestRepository.expireOpenPastExpiration(now, this.batchSize);
    }

    private async tick(): Promise<void> {
        if (this.running) {
            return;
        }

        this.running = true;
        const lockTtlMs = this.intervalMs + RequestToPayExpireScheduler.LOCK_TTL_BUFFER_MS;
        const token = await this.redisClient.acquireLock(
            RequestToPayExpireScheduler.LOCK_KEY,
            lockTtlMs,
        );

        if (token == null) {
            this.running = false;
            return;
        }

        try {
            const expired = await this.expireDue();
            if (expired > 0) {
                this.logger.log(`Expired ${expired} open request-to-pay row(s).`);
            }
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            this.logger.error(`Request-to-pay expire tick failed; retrying next interval: ${message}`);
        } finally {
            await this.redisClient.releaseLock(RequestToPayExpireScheduler.LOCK_KEY, token);
            this.running = false;
        }
    }
}

export namespace RequestToPayExpireScheduler {

    export interface Options {
        enabled?: boolean;
        intervalMs?: number;
        batchSize?: number;
    }
}
