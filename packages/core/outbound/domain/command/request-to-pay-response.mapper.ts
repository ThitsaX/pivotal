// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {RequestToPay} from '../model';
import {RequestToPayParty, RequestToPayResponse} from '../dto';

export class RequestToPayResponseMapper {

    static fromEntity(entity: RequestToPay): RequestToPayResponse {
        const response = new RequestToPayResponse();
        response.transactionRequestId = entity.transactionRequestId;
        response.homeR2PTxId = entity.homeId ?? '';
        response.status = entity.status;
        response.payer = RequestToPayResponseMapper.toPayer(entity);
        response.payee = RequestToPayResponseMapper.toPayee(entity);
        response.amount = entity.amount;
        response.currency = entity.currency;
        response.expiration = entity.expiration.toISOString();
        response.note = entity.note ?? undefined;
        response.createdAt = entity.createdAt.toISOString();
        response.updatedAt = entity.updatedAt.toISOString();
        response.transferId = entity.completedTransferId ?? undefined;
        response.completedAt = entity.completedAt?.toISOString();
        return response;
    }

    private static toPayer(entity: RequestToPay): RequestToPayParty {
        const payer = new RequestToPayParty();
        payer.fspId = entity.payerFspId;
        payer.idType = entity.payerIdType;
        payer.idValue = entity.payerIdValue;
        payer.idSubValue = entity.payerIdSubValue ?? undefined;
        return payer;
    }

    private static toPayee(entity: RequestToPay): RequestToPayParty {
        const payee = new RequestToPayParty();
        payee.fspId = entity.payeeFspId;
        payee.idType = entity.payeeIdType;
        payee.idValue = entity.payeeIdValue;
        payee.displayName = entity.payeeDisplayName ?? undefined;
        return payee;
    }
}
