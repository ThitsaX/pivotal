// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {it} from 'node:test';
import {ActivityAction, activityChanges} from '@core/audit/activity';

it('keeps approved changes together and drops unapproved fields', () => {
    const before = {role: 'OPERATOR', fspId: 'orange', isActive: true, passwordHash: 'old-canary'};
    const after = {role: 'ADMIN', fspId: 'orange', isActive: false, passwordHash: 'new-canary'};
    assert.deepEqual(activityChanges(ActivityAction.UserUpdate, before, after), {
        role: {old: 'OPERATOR', new: 'ADMIN'},
        isActive: {old: true, new: false},
    });
    assert.deepEqual(activityChanges(ActivityAction.UserUpdate, after, after), {});
});

it('removes URL credentials, paths, and nested secret values before producing a diff', () => {
    const difference = activityChanges(ActivityAction.EndpointUpdate,
        {callbackEndpoints: {QUOTES: 'https://user:old-canary@old.example/path?key=old-canary'}},
        {callbackEndpoints: {QUOTES: 'https://user:new-canary@new.example/new-canary#new-canary',
            privateKey: 'other-canary', credentials: {nested: 'nested-canary'}}},
    );
    assert.deepEqual(difference, {
        callbackEndpoints: {old: {QUOTES: 'https://old.example'}, new: {QUOTES: 'https://new.example'}},
    });
    const redactedChange = activityChanges(ActivityAction.EndpointUpdate,
        {callbackEndpoints: {QUOTES: 'https://same.example/path-one'}},
        {callbackEndpoints: {QUOTES: 'https://same.example/path-two'}},
    );
    assert.deepEqual(redactedChange, {callbackEndpoints: {old: null, new: null, redacted: true}});
});
