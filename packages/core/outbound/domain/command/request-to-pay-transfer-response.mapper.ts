// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Extension, ExtensionList, QuotesIDPutResponse} from '@shared/fspiop';
import {RequestToPayTransferCache} from '../cache';
import {
    RequestToPayTransferPayee,
    RequestToPayTransferResponse,
} from '../dto';
import {RequestToPay, RequestToPayAttemptState} from '../model';

export class RequestToPayTransferResponseMapper {
    private static readonly FEE_EXTENSION_KEYS = new Set([
        'payeefee',
        'payerfee',
        'schemefee',
    ]);

    static fromQuote(
        entity: RequestToPay,
        transferId: string,
        homeTransactionId: string,
        quote: QuotesIDPutResponse,
    ): RequestToPayTransferResponse {
        const response = RequestToPayTransferResponseMapper.fromEntityAndQuote(
            entity,
            transferId,
            homeTransactionId,
            quote,
            RequestToPayAttemptState.WaitingForQuoteAcceptance,
        );
        response.quoteExpiration = quote.expiration;

        const payee = new RequestToPayTransferPayee();
        payee.fspId = entity.payeeFspId;
        payee.displayName = entity.payeeDisplayName ?? undefined;
        response.payee = payee;
        response.note = entity.note ?? undefined;
        return response;
    }

    static fromCache(
        cache: RequestToPayTransferCache,
        entity: RequestToPay,
        currentState: RequestToPayAttemptState,
        completedTimestamp?: string,
    ): RequestToPayTransferResponse {
        const quote = cache.quotes;
        if (quote == null) {
            const response = new RequestToPayTransferResponse();
            response.transactionRequestId = entity.transactionRequestId;
            response.transferId = cache.transferId;
            response.homeTransactionId = cache.homeTransactionId;
            response.currentState = currentState;
            response.amount = entity.amount;
            response.currency = entity.currency;
            response.payerFee = '0';
            response.payeeFee = '0';
            response.schemeFee = '0';
            response.transferAmount = entity.amount;
            response.completedTimestamp = completedTimestamp;
            return response;
        }

        const response = RequestToPayTransferResponseMapper.fromEntityAndQuote(
            entity,
            cache.transferId,
            cache.homeTransactionId,
            quote,
            currentState,
        );
        response.completedTimestamp = completedTimestamp;
        return response;
    }

    private static fromEntityAndQuote(
        entity: RequestToPay,
        transferId: string,
        homeTransactionId: string,
        quote: QuotesIDPutResponse,
        currentState: RequestToPayAttemptState,
    ): RequestToPayTransferResponse {
        const feeByKey = RequestToPayTransferResponseMapper.indexExtensions(
            RequestToPayTransferResponseMapper.toExtensionArray(quote.extensionList),
        );

        const response = new RequestToPayTransferResponse();
        response.transactionRequestId = entity.transactionRequestId;
        response.transferId = transferId;
        response.homeTransactionId = homeTransactionId;
        response.currentState = currentState;
        response.amount = entity.amount;
        response.currency = entity.currency;
        response.payerFee = feeByKey.get('payerfee') ?? '0';
        response.payeeFee = feeByKey.get('payeefee') ?? quote.payeeFspFee?.amount ?? '0';
        response.schemeFee = feeByKey.get('schemefee') ?? '0';
        response.transferAmount = quote.transferAmount.amount;
        return response;
    }

    private static toExtensionArray(extensionList: ExtensionList | undefined): Array<Extension> | undefined {
        return extensionList?.extension;
    }

    private static indexExtensions(
        extensionList: Array<Extension> | undefined,
    ): Map<string, string> {
        const map = new Map<string, string>();

        for (const ext of extensionList ?? []) {
            const key = ext.key?.trim().toLowerCase();
            const value = ext.value?.trim();
            if (key && value && RequestToPayTransferResponseMapper.FEE_EXTENSION_KEYS.has(key)) {
                map.set(key, value);
            }
        }

        return map;
    }
}
