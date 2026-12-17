// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {isDeepStrictEqual} from 'node:util';
import {ActivityAction, activityActions} from './activity-audit.actions';

type JsonValue = null | string | number | boolean | JsonValue[] | {[key: string]: JsonValue};
export type ActivityChanges = Record<string, {old: JsonValue; new: JsonValue; redacted?: true}>;
export type ActivitySnapshot = Record<string, unknown>;

const sensitiveKey = /password|passphrase|passcode|token|private.?key|credential|secret|authorization|cookie|(?:^|[_-])pin(?:$|[_-])|api.?key/i;
const sensitiveText = /-----BEGIN |\b(?:Bearer|Basic)\s+\S+|(?:password|passphrase|passcode|token|secret|pin|api.?key)\s*[:=]|\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/i;

function plainObject(input: unknown): input is Record<string, unknown> {
    if (input == null || typeof input !== 'object') {
        return false;
    }
    const prototype: unknown = Object.getPrototypeOf(input);
    return prototype === Object.prototype || prototype === null;
}

function clean(value: unknown, endpoints: boolean, depth = 0): JsonValue {
    if (value == null || depth > 6) {
        return null;
    }
    if (typeof value === 'string') {
        if (endpoints || value.includes('://')) {
            try {
                const url = new URL(value);
                // Paths, user info, query parameters and fragments can all contain credentials.
                return (url.protocol === 'http:' || url.protocol === 'https:') ? url.origin : null;
            } catch {
                return null;
            }
        }
        if (sensitiveText.test(value)) {
            return null;
        }
        return value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 512);
    }
    if (typeof value === 'boolean' || typeof value === 'number') {
        return value;
    }
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    if (Array.isArray(value)) {
        return value.map((item) => clean(item, endpoints, depth + 1));
    }
    if (plainObject(value)) {
        return Object.fromEntries(Object.entries(value)
            .filter(([key]) => !sensitiveKey.test(key) && /^[A-Za-z0-9_.-]{1,128}$/.test(key))
            .map(([key, item]) => [key, clean(item, endpoints, depth + 1)]));
    }
    return null;
}

const redacted = {old: null, new: null, redacted: true} as const;

export function activityChanges(
    action: ActivityAction,
    before: ActivitySnapshot | null,
    after: ActivitySnapshot | null,
    redactedFields: readonly string[] = [],
): ActivityChanges {
    const definition = activityActions[action];
    if ((before !== null && !plainObject(before)) || (after !== null && !plainObject(after))) {
        throw new TypeError('Activity audit snapshots must be objects.');
    }

    const changes: ActivityChanges = {};
    for (const field of definition.fields ?? []) {
        // An omitted field is unverified. A null snapshot is a verified absence (create/delete).
        if ((before !== null && !Object.prototype.hasOwnProperty.call(before, field)) || (after !== null && !Object.prototype.hasOwnProperty.call(after, field))) {
            continue;
        }

        const rawOld = before?.[field] ?? null;
        const rawNew = after?.[field] ?? null;
        if (isDeepStrictEqual(rawOld, rawNew)) {
            continue;
        }

        const endpointField = field === 'callbackEndpoints';
        const old = clean(rawOld, endpointField);
        const next = clean(rawNew, endpointField);
        const obscured = (old === null && rawOld !== null) || (next === null && rawNew !== null);
        changes[field] = obscured || isDeepStrictEqual(old, next) ? redacted : {old, new: next};
    }
    for (const field of definition.redactedFields ?? []) {
        if (redactedFields.includes(field)) {
            changes[field] = redacted;
        }
    }
    return changes;
}
