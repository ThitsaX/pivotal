// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import type {DateTimeDisplayParts} from './types';

export function auditDateTimeFormatter(timeZone: string): Intl.DateTimeFormat {
    return new Intl.DateTimeFormat('en-GB', {
        timeZone,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        timeZoneName: 'shortOffset',
    });
}

export function formatAuditDateTime(value: unknown, formatter: Intl.DateTimeFormat): DateTimeDisplayParts | null {
    if (typeof value !== 'string') {
        return null;
    }

    const instant = new Date(value);
    if (Number.isNaN(instant.getTime())) {
        return null;
    }

    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({type, value}) => [type, value]));
    return {
        date: `${parts.day}-${parts.month}-${parts.year}`,
        time: `${parts.hour}:${parts.minute}:${parts.second}`,
        zone: parts.timeZoneName ?? formatter.resolvedOptions().timeZone,
    };
}
