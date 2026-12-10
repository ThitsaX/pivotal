// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Currency} from '@shared/fspiop';
import {RequestToPayAttemptState, RequestToPayStatus} from '../model';
import {RequestToPayTransferPayee} from './request-to-pay-transfer-response';

export class RequestToPayTransferLastAttempt {
    transferId?: string;
    homeTransactionId?: string;
    currentState!: RequestToPayAttemptState;
    transferAmount?: string;
    completedTimestamp?: string;
}

export class RequestToPayTransferStatusResponse {
    transactionRequestId!: string;
    status!: RequestToPayStatus;
    amount!: string;
    currency!: Currency;
    expiration!: string;
    note?: string;
    payee!: RequestToPayTransferPayee;
    lastAttempt?: RequestToPayTransferLastAttempt;
}
