// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {DbTarget} from '@shared/typeorm';
import {EntityManager, Repository} from 'typeorm';
import {Role} from '../model';
import {PIVOTAL_DB_READ_CONNECTION_NAME, PIVOTAL_DB_WRITE_CONNECTION_NAME} from './pivotal-connection-name';

export interface RoleUpdate {
    name?:        string;
    description?: string | null;
}

@Injectable()
export class RoleRepository {

    constructor(
        @InjectRepository(Role, PIVOTAL_DB_WRITE_CONNECTION_NAME)
        private readonly writeRepository: Repository<Role>,
        @InjectRepository(Role, PIVOTAL_DB_READ_CONNECTION_NAME)
        private readonly readRepository: Repository<Role>,
    ) {
    }

    async save(entity: Role, manager?: EntityManager): Promise<Role> {
        return this.getRepository(DbTarget.Write, manager).save(entity);
    }

    async findById(
        id: string, target: DbTarget = DbTarget.Read, manager?: EntityManager, lock?: 'pessimistic_write' | 'pessimistic_read',
    ): Promise<Role | null> {
        return this.getRepository(target, manager).findOne({where: {id}, lock: lock == null ? undefined : {mode: lock}});
    }

    async findByCode(
        code: string, target: DbTarget = DbTarget.Read, manager?: EntityManager,
    ): Promise<Role | null> {
        return this.getRepository(target, manager).findOne({where: {code}});
    }

    async findByName(
        name: string, target: DbTarget = DbTarget.Read, manager?: EntityManager,
    ): Promise<Role | null> {
        return this.getRepository(target, manager).findOne({where: {name}});
    }

    async findAll(target: DbTarget = DbTarget.Read): Promise<Role[]> {
        return this.getRepository(target).find({order: {createdAt: 'ASC'}});
    }

    async update(id: string, partial: RoleUpdate, manager?: EntityManager): Promise<void> {
        await this.getRepository(DbTarget.Write, manager).update({id}, partial);
    }

    async delete(id: string, manager?: EntityManager): Promise<void> {
        await this.getRepository(DbTarget.Write, manager).delete({id});
    }

    async count(target: DbTarget = DbTarget.Read): Promise<number> {
        return this.getRepository(target).count();
    }

    private getRepository(target: DbTarget, manager?: EntityManager): Repository<Role> {
        if (manager != null) {
            return manager.getRepository(Role);
        }

        if (target === DbTarget.Write) {
            return this.writeRepository;
        }

        return this.readRepository;
    }
}
