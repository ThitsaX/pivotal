// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {DbTarget} from '@shared/typeorm';
import {EntityManager, IsNull, Repository} from 'typeorm';
import {RefreshToken} from '../model';
import {PIVOTAL_DB_READ_CONNECTION_NAME, PIVOTAL_DB_WRITE_CONNECTION_NAME} from './pivotal-connection-name';

@Injectable()
export class RefreshTokenRepository {

    constructor(
        @InjectRepository(RefreshToken, PIVOTAL_DB_WRITE_CONNECTION_NAME)
        private readonly writeRepository: Repository<RefreshToken>,
        @InjectRepository(RefreshToken, PIVOTAL_DB_READ_CONNECTION_NAME)
        private readonly readRepository: Repository<RefreshToken>,
    ) {
    }

    async save(entity: RefreshToken, manager?: EntityManager): Promise<RefreshToken> {
        return this.getRepository(DbTarget.Write, manager).save(entity);
    }

    async findByTokenHash(
        tokenHash: string, target: DbTarget = DbTarget.Read, manager?: EntityManager, lock?: 'pessimistic_write' | 'pessimistic_read',
    ): Promise<RefreshToken | null> {
        return this.getRepository(target, manager).findOne({where: {tokenHash}, lock: lock == null ? undefined : {mode: lock}});
    }

    async findByFamilyId(familyId: string, target: DbTarget = DbTarget.Read): Promise<RefreshToken[]> {
        return this.getRepository(target).find({where: {familyId}});
    }

    async findActiveByUserId(userId: string, target: DbTarget = DbTarget.Read): Promise<RefreshToken[]> {
        return this.getRepository(target).find({where: {userId, revokedAt: IsNull()}});
    }

    async markRevoked(id: string, replacedBy: string | null = null, manager?: EntityManager): Promise<void> {
        await this.getRepository(DbTarget.Write, manager).update({id}, {revokedAt: new Date(), replacedBy});
    }

    async revokeFamily(familyId: string): Promise<void> {
        await this.writeRepository.update(
            {familyId, revokedAt: IsNull()},
            {revokedAt: new Date()},
        );
    }

    async revokeAllForUser(userId: string, manager?: EntityManager): Promise<void> {
        await this.getRepository(DbTarget.Write, manager).update(
            {userId, revokedAt: IsNull()},
            {revokedAt: new Date()},
        );
    }

    private getRepository(target: DbTarget, manager?: EntityManager): Repository<RefreshToken> {
        if (manager != null) {
            return manager.getRepository(RefreshToken);
        }

        if (target === DbTarget.Write) {
            return this.writeRepository;
        }

        return this.readRepository;
    }
}
