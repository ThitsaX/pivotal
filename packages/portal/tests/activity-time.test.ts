// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {activityLocalTime, activityTimeFormatter, activityTimeToUtc} from '../src/modules/audit/activity-time.ts';
import {auditDateTimeFormatter, formatAuditDateTime} from '../src/modules/audit/date-time.ts';

test('uses the selected zone for audit search bounds and display', () => {
    const utc = activityTimeFormatter('UTC');
    const bangkok = activityTimeFormatter('Asia/Bangkok');
    const instant = '2026-11-26T17:15:00.000Z';

    assert.equal(activityTimeToUtc('2026-11-26T17:15:00', utc), instant);
    assert.equal(activityTimeToUtc('2026-11-27T00:15', bangkok), instant);
    assert.equal(activityLocalTime(new Date(instant), bangkok), '2026-11-27T00:15:00');
    assert.equal(activityTimeToUtc('2026-11-27T00:15', activityTimeFormatter('Asia/Kathmandu')), '2026-11-26T18:30:00.000Z');
});

test('handles skipped and repeated clock times when daylight saving changes', () => {
    const newYork = activityTimeFormatter('America/New_York');

    assert.equal(activityTimeToUtc('2026-03-08T02:30', newYork), null);
    assert.equal(activityTimeToUtc('2026-11-01T01:30', newYork), '2026-11-01T05:30:00.000Z');
    assert.equal(activityTimeToUtc('2026-04-31T12:00', newYork), null);
});

test('formats table timestamps with the selected offset at the time of the event', () => {
    const instant = '2026-11-27T11:20:03.612000Z';
    assert.deepEqual(formatAuditDateTime(instant, auditDateTimeFormatter('Asia/Bangkok')), {
        date: '27-Nov-2026',
        time: '18:20:03',
        zone: 'GMT+7',
    });
    const newYork = auditDateTimeFormatter('America/New_York');
    assert.equal(formatAuditDateTime('2026-11-01T05:30:00Z', newYork)?.zone, 'GMT-4');
    assert.equal(formatAuditDateTime('2026-11-01T06:30:00Z', newYork)?.zone, 'GMT-5');
    assert.equal(formatAuditDateTime('invalid', newYork), null);
});
