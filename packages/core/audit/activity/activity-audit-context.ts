// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAction} from './activity-audit.actions';

export const ACTIVITY_AUDIT_HUB = 'HUB';

export interface ActivityActor {
    userId: string;
    fspId: string | null;
}

export function activityActor(userId: string, scope: string | undefined, fspId: string | null): ActivityActor {
    if (scope === 'HUB' && fspId === null) {
        return {userId, fspId: ACTIVITY_AUDIT_HUB};
    }
    return {userId, fspId: scope === 'DFSP' && fspId && fspId !== ACTIVITY_AUDIT_HUB ? fspId : null};
}

/** One instance per audited request. Only guards and domain handlers can populate it. */
export class ActivityAuditContext {
    actor: ActivityActor | null = null;
    resourceId: string | null = null;
    targetFspId: string | null = null;
    recorded = false;
    remoteEffectPossible = false;
    externalErrorCode?: string;

    constructor(public action: ActivityAction) {
    }

    target(resourceId: string | null, fspId: string | null = null): void {
        this.resourceId = resourceId;
        this.targetFspId = fspId === ACTIVITY_AUDIT_HUB ? null : fspId;
    }
}

export function isConfirmedRemoteRejection(status: number | undefined): boolean {
    return status != null && status >= 400 && status < 500 && status !== 408;
}
