// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.

const dayMs = 24 * 60 * 60 * 1000;

export function activityTimeFormatter(timeZone: string): Intl.DateTimeFormat {
    return new Intl.DateTimeFormat('en-GB', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    });
}

export function activityLocalTime(instant: Date, formatter: Intl.DateTimeFormat): string {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(({type, value}) => [type, value]));
    return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export function activityTimeToUtc(value: string, formatter: Intl.DateTimeFormat): string | null {
    const match = /^([1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2}))?$/.exec(value);
    if (match == null) {
        return null;
    }

    const localTime = `${match[1]}:${match[2] ?? '00'}`;
    const guess = new Date(`${localTime}Z`);
    if (Number.isNaN(guess.getTime()) || guess.toISOString().slice(0, 19) !== localTime) {
        return null;
    }

    // Sample both sides of a clock change, then check the candidates against the local input.
    // When a clock repeats an hour, the earlier occurrence is the default for newly entered times.
    const offsets = [-dayMs, 0, dayMs].map((shift) => {
        const sampled = guess.getTime() + shift;
        const wallTime = activityLocalTime(new Date(sampled), formatter);
        return Date.parse(`${wallTime}Z`) - sampled;
    });
    const candidates = [...new Set(offsets.filter(Number.isFinite))]
        .map((offset) => guess.getTime() - offset)
        .filter((instant) => activityLocalTime(new Date(instant), formatter) === localTime);

    return candidates.length === 0 ? null : new Date(Math.min(...candidates)).toISOString();
}
