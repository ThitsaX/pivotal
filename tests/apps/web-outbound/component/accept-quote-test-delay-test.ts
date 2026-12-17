// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {AcceptQuoteTestDelay} from '../../../../packages/apps/web-outbound/component/accept-quote-test-delay';

function recordingDelay(delayMs: number, participants: string[]): {delay: AcceptQuoteTestDelay; slept: number[]} {
    const slept: number[] = [];
    const delay = new AcceptQuoteTestDelay(delayMs, participants, async (ms) => {
        slept.push(ms);
    });

    return {delay, slept};
}

describe('AcceptQuoteTestDelay', () => {
    it('is off by default', async () => {
        const delay = AcceptQuoteTestDelay.disabled();

        assert.equal(delay.enabled, false);
        assert.equal(await delay.apply('dfsp1'), false);
    });

    it('waits for a listed payer, matching case and spaces loosely', async () => {
        const {delay, slept} = recordingDelay(30000, [' DFSP1 ', 'dfsp2']);

        assert.equal(await delay.apply('dfsp1'), true);
        assert.equal(await delay.apply('Dfsp2'), true);
        assert.deepEqual(slept, [30000, 30000]);
    });

    it('does not wait for a payer that is not listed', async () => {
        const {delay, slept} = recordingDelay(30000, ['dfsp1']);

        assert.equal(await delay.apply('dfsp3'), false);
        assert.equal(await delay.apply(undefined), false);
        assert.deepEqual(slept, []);
    });

    it('stays off with a zero delay even when DFSPs are listed', async () => {
        const {delay, slept} = recordingDelay(0, ['dfsp1']);

        assert.equal(delay.enabled, false);
        assert.equal(await delay.apply('dfsp1'), false);
        assert.deepEqual(slept, []);
    });

    it('delays no one when the list is empty', async () => {
        const {delay, slept} = recordingDelay(30000, AcceptQuoteTestDelay.parseParticipants(' , '));

        assert.equal(delay.enabled, false);
        assert.equal(await delay.apply('dfsp1'), false);
        assert.deepEqual(slept, []);
    });

    it('rejects a delay above the cap', () => {
        assert.throws(
            () => new AcceptQuoteTestDelay(AcceptQuoteTestDelay.MAX_DELAY_MS + 1, ['dfsp1']),
            /must be an integer from 0 to 120000 ms/,
        );
    });
});
