// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {In, Repository} from 'typeorm';
import {PIVOTAL_DB_WRITE_CONNECTION_NAME} from '@core/audit/domain/repository';
import {RequestToPayAttempt, RequestToPayAttemptState} from '../model';

const IN_PROGRESS_STATES: ReadonlyArray<RequestToPayAttemptState> = [
    RequestToPayAttemptState.Quoting,
    RequestToPayAttemptState.WaitingForQuoteAcceptance,
    RequestToPayAttemptState.Pending,
];

@Injectable()
export class RequestToPayAttemptRepository {

    constructor(
        @InjectRepository(RequestToPayAttempt, PIVOTAL_DB_WRITE_CONNECTION_NAME)
        private readonly repository: Repository<RequestToPayAttempt>,
    ) {
    }

    async findLatestByRequestToPayId(requestToPayId: string): Promise<RequestToPayAttempt | null> {
        return this.repository.findOne({
            where: {requestToPayId},
            order: {id: 'DESC'},
        });
    }

    async hasInProgressAttempt(requestToPayId: string): Promise<boolean> {
        const count = await this.repository.count({
            where: {
                requestToPayId,
                state: In([...IN_PROGRESS_STATES]),
            },
        });
        return count > 0;
    }

    async save(entity: RequestToPayAttempt): Promise<RequestToPayAttempt> {
        return this.repository.save(entity);
    }
}
