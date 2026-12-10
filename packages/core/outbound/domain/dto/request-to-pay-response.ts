// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Currency} from '@shared/fspiop';
import {RequestToPayStatus} from '../model';
import {RequestToPayParty} from './request-to-pay-request';

export class RequestToPayResponse {
    transactionRequestId!: string;
    homeR2PTxId!: string;
    status!: RequestToPayStatus;
    payer!: RequestToPayParty;
    payee!: RequestToPayParty;
    amount!: string;
    currency!: Currency;
    expiration!: string;
    note?: string;
    createdAt!: string;
    updatedAt?: string;
    transferId?: string;
    completedAt?: string;
}
