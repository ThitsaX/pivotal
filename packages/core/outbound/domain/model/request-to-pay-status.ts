// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.

/**
 * Lifecycle of a request-to-pay row (Pivotal status, not Mojaloop TR state).
 */
export enum RequestToPayStatus {
    Sent = 'SENT',
    Open = 'OPEN',
    Completed = 'COMPLETED',
    Rejected = 'REJECTED',
    Expired = 'EXPIRED',
    Failed = 'FAILED',
}
