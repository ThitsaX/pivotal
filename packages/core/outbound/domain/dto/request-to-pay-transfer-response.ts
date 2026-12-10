// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Currency} from '@shared/fspiop';
import {RequestToPayAttemptState} from '../model';

export class RequestToPayTransferPayee {
    fspId!: string;
    displayName?: string;
}

export class RequestToPayTransferResponse {
    transactionRequestId!: string;
    transferId!: string;
    homeTransactionId!: string;
    currentState!: RequestToPayAttemptState;
    amount!: string;
    currency!: Currency;
    payerFee!: string;
    payeeFee!: string;
    schemeFee!: string;
    transferAmount!: string;
    quoteExpiration?: string;
    payee?: RequestToPayTransferPayee;
    note?: string;
    completedTimestamp?: string;
}
