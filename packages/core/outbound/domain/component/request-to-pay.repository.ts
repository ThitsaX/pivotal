// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {Repository} from 'typeorm';
import {PIVOTAL_DB_WRITE_CONNECTION_NAME} from '@core/audit/domain/repository';
import {RequestToPay, RequestToPayRole, RequestToPayStatus} from '../model';

@Injectable()
export class RequestToPayRepository {

    constructor(
        @InjectRepository(RequestToPay, PIVOTAL_DB_WRITE_CONNECTION_NAME)
        private readonly repository: Repository<RequestToPay>,
    ) {
    }

    async findOpenByFspAndHomeId(fspId: string, homeId: string): Promise<RequestToPay | null> {
        return this.repository.findOne({
            where: {
                fspId,
                role: RequestToPayRole.Payee,
                openHomeId: homeId,
            },
        });
    }

    async findByTransactionRequestId(
        fspId: string,
        transactionRequestId: string,
        role: RequestToPayRole = RequestToPayRole.Payee,
    ): Promise<RequestToPay | null> {
        return this.repository.findOne({
            where: {
                fspId,
                transactionRequestId,
                role,
            },
        });
    }

    async save(entity: RequestToPay): Promise<RequestToPay> {
        return this.repository.save(entity);
    }

    /**
     * Marks a batch of past-due OPEN rows EXPIRED (both PAYEE and PAYER).
     * Uses LIMIT so large tables are drained across ticks instead of one heavy update.
     */
    async expireOpenPastExpiration(now: Date, limit: number): Promise<number> {
        if (limit <= 0) {
            return 0;
        }

        const result = await this.repository.createQueryBuilder()
            .update(RequestToPay)
            .set({
                status: RequestToPayStatus.Expired,
                openHomeId: null,
                updatedAt: now,
            })
            .where('status = :status', {status: RequestToPayStatus.Open})
            .andWhere('expiration <= :now', {now})
            .orderBy('expiration', 'ASC')
            .limit(limit)
            .execute();

        return result.affected ?? 0;
    }
}
