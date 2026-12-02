// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {OnModuleDestroy, OnModuleInit} from '@nestjs/common';
import {connect, JSONCodec, NatsConnection} from 'nats';

/**
 * Shared NATS connection for Pivotal services.
 *
 * Reconnect behaviour is controlled by env (so deploy can tune without a code change):
 * - `NATS_MAX_RECONNECT_ATTEMPTS` — default `-1` (unlimited). Set e.g. `30` or `40` to cap.
 * - `NATS_RECONNECT_TIME_WAIT_MS` — delay between attempts; default `2000`.
 *
 * `waitOnFirstConnect` is always on: a missing NATS at process start retries instead of
 * failing the Nest bootstrap.
 */
export class NatsClientService implements OnModuleInit, OnModuleDestroy {

    readonly codec = JSONCodec();

    private connection: NatsConnection | undefined;

    constructor(private readonly natsUrl: string) {}

    async onModuleInit(): Promise<void> {

        if (this.natsUrl.trim().length === 0) {
            // No URL configured. Left unconnected rather than throwing, so a service whose use of
            // NATS is an optimisation still starts; `isConnected` lets those callers stand down
            // instead of failing. A service that genuinely requires NATS asks for `nc` and gets a
            // clear error rather than a confused connection failure.
            return;
        }

        this.connection = await connect({
            servers: this.natsUrl,
            waitOnFirstConnect: true,
            maxReconnectAttempts: parseMaxReconnectAttempts(
                process.env['NATS_MAX_RECONNECT_ATTEMPTS'],
            ),
            reconnectTimeWait: parseReconnectTimeWaitMs(
                process.env['NATS_RECONNECT_TIME_WAIT_MS'],
            ),
        });
    }

    async onModuleDestroy(): Promise<void> {
        await this.connection?.drain();
    }

    /** Whether there is a connection to use, so optional consumers can skip themselves. */
    get isConnected(): boolean {
        return this.connection != null;
    }

    get nc(): NatsConnection {
        if (!this.connection) {
            throw new Error(
                'NATS connection is not established. Set NATS_URL, or check that this service '
                + 'should be using NATS at all.',
            );
        }
        return this.connection;
    }
}

/** `-1` means unlimited; unset/invalid values fall back to unlimited. */
export function parseMaxReconnectAttempts(raw: string | undefined): number {
    const trimmed = raw?.trim();
    if (trimmed == null || trimmed.length === 0) {
        return -1;
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < -1) {
        return -1;
    }
    return parsed;
}

/** Delay between reconnect attempts in ms; unset/invalid falls back to nats.js default. */
export function parseReconnectTimeWaitMs(raw: string | undefined): number {
    const trimmed = raw?.trim();
    if (trimmed == null || trimmed.length === 0) {
        return 2000;
    }
    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 0) {
        return 2000;
    }
    return parsed;
}
