// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {IQueryHandler, QueryHandler} from '@nestjs/cqrs';
import {FspiopErrors, FspiopException} from '@shared/fspiop';
import {RequestToPayRepository} from '../component';
import {RequestToPayRole} from '../model';
import {RequestToPayResponseMapper} from '../command/request-to-pay-response.mapper';
import {GetRequestToPayQuery} from './get-request-to-pay.query';

@QueryHandler(GetRequestToPayQuery)
export class GetRequestToPayHandler
    implements IQueryHandler<GetRequestToPayQuery, GetRequestToPayQuery.Output> {

    constructor(
        @Inject(RequestToPayRepository)
        private readonly repository: RequestToPayRepository,
    ) {
    }

    async execute(query: GetRequestToPayQuery): Promise<GetRequestToPayQuery.Output> {
        const {source, transactionRequestId} = query.input;
        const entity = await this.repository.findByTransactionRequestId(
            source,
            transactionRequestId,
            RequestToPayRole.Payee,
        );

        if (entity == null) {
            throw new FspiopException(
                FspiopErrors.TRANSACTION_REQUEST_ID_NOT_FOUND,
                `transactionRequestId '${transactionRequestId}' was not found.`,
            );
        }

        return new GetRequestToPayQuery.Output(RequestToPayResponseMapper.fromEntity(entity));
    }
}
