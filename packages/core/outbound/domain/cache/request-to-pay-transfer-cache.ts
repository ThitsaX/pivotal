// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {
    AmountType,
    Currency,
    Party,
    QuotesIDPutResponse,
} from '@shared/fspiop';
import type {OriginalIso20022QuoteResponsePayload} from '@shared/iso20022';

/**
 * Redis session for one RTP payment attempt between quote and transfer accept.
 * Keyed by {@link transferId}.
 */
export class RequestToPayTransferCache {
    transactionRequestId!: string;
    transferId!: string;
    quoteId!: string;
    homeTransactionId!: string;
    payerFsp!: string;
    payeeFsp!: string;
    payer!: Party;
    payee!: Party;
    amountType!: AmountType;
    amount!: string;
    currency!: Currency;
    note?: string;
    quotes?: QuotesIDPutResponse;
    iso20022QuoteResponse?: OriginalIso20022QuoteResponsePayload;
    initiatedTimestamp!: string;
}
