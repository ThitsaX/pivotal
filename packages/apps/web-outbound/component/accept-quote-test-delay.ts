// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.

/**
 * Test-only: holds back the PUT /sendmoney accept-quote response for the listed payer DFSPs, so
 * their integration team can see their own timeout fire and check that they then call GetStatus.
 *
 * The wait happens after the transfer has finished, so GetStatus already returns the real final
 * state while the caller is still waiting. Holding it back before the Hub call instead would only
 * ever show "not found" or "pending", which is not the case being tested.
 *
 * Off unless both a positive delay and at least one DFSP are given. An empty list delays no one,
 * never everyone, so a half-filled config cannot slow down every DFSP.
 */
export class AcceptQuoteTestDelay {

    // A typo such as an extra zero must not hold requests open for minutes.
    static readonly MAX_DELAY_MS = 120_000;

    private readonly participants: ReadonlySet<string>;

    constructor(
        readonly delayMs: number,
        participants: Iterable<string>,
        private readonly sleep: (ms: number) => Promise<void> = AcceptQuoteTestDelay.defaultSleep,
    ) {
        if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > AcceptQuoteTestDelay.MAX_DELAY_MS) {
            throw new Error(
                `Accept-quote test delay must be an integer from 0 to ${AcceptQuoteTestDelay.MAX_DELAY_MS} ms; `
                + `got ${delayMs}.`,
            );
        }

        this.participants = new Set(
            [...participants]
                .map(AcceptQuoteTestDelay.normalize)
                .filter((participant) => participant.length > 0),
        );
    }

    static disabled(): AcceptQuoteTestDelay {
        return new AcceptQuoteTestDelay(0, []);
    }

    /** Splits a comma-separated list, as the environment variable gives it. */
    static parseParticipants(raw: string | undefined): string[] {
        return (raw ?? '').split(',');
    }

    get enabled(): boolean {
        return this.delayMs > 0 && this.participants.size > 0;
    }

    get participantList(): string[] {
        return [...this.participants];
    }

    appliesTo(payerFsp: string | undefined): boolean {
        if (!this.enabled || payerFsp == null) {
            return false;
        }

        return this.participants.has(AcceptQuoteTestDelay.normalize(payerFsp));
    }

    /** Waits when the payer is listed; returns whether it waited. */
    async apply(payerFsp: string | undefined): Promise<boolean> {
        if (!this.appliesTo(payerFsp)) {
            return false;
        }

        await this.sleep(this.delayMs);

        return true;
    }

    private static normalize(participant: string): string {
        return participant.trim().toLowerCase();
    }

    private static defaultSleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }
}
