// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {it} from 'node:test';
import {ActivityAction, ActivityAuditContext} from '@core/audit/activity';
import {trackLedgerWrites} from '@core/participant/domain/command/participant-audit';
import {CentralLedgerException} from '@shared/central-ledger';

it('distinguishes a confirmed remote rejection from an uncertain or partial write', async () => {
    const denied = new CentralLedgerException('RAW_UPSTREAM_CODE', 'fixture', 400);
    const reject = () => Promise.reject(denied);
    const firstWrite = new ActivityAuditContext(ActivityAction.EndpointUpdate);
    await assert.rejects(trackLedgerWrites(firstWrite)(reject), denied);
    assert.equal(firstWrite.remoteEffectPossible, false);
    assert.equal(firstWrite.externalErrorCode, 'CENTRAL_LEDGER_HTTP_400');

    const partial = new ActivityAuditContext(ActivityAction.EndpointUpdate);
    const write = trackLedgerWrites(partial);
    await write(async () => 'created');
    await assert.rejects(write(reject), denied);
    assert.equal(partial.remoteEffectPossible, true);

    const timeout = new ActivityAuditContext(ActivityAction.EndpointUpdate);
    await assert.rejects(trackLedgerWrites(timeout)(() => Promise.reject(new Error('fixture timeout'))));
    assert.equal(timeout.remoteEffectPossible, true);
    assert.equal(timeout.externalErrorCode, 'CENTRAL_LEDGER_COMMUNICATION_ERROR');
});
