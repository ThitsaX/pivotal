// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.

/**
 * State of one payment attempt against an open request to pay.
 */
export enum RequestToPayAttemptState {
    Quoting = 'QUOTING',
    WaitingForQuoteAcceptance = 'WAITING_FOR_QUOTE_ACCEPTANCE',
    Pending = 'PENDING',
    Completed = 'COMPLETED',
    Aborted = 'ABORTED',
    Rejected = 'REJECTED',
}
