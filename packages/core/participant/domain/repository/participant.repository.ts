// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable} from '@nestjs/common';
import {InjectRepository} from '@nestjs/typeorm';
import {DbTarget} from '@shared/typeorm';
import {EntityManager, Repository} from 'typeorm';
import {Participant} from '../model';
import {PIVOTAL_DB_READ_CONNECTION_NAME, PIVOTAL_DB_WRITE_CONNECTION_NAME} from './pivotal-connection-name';

@Injectable()
export class ParticipantRepository {

    constructor(
        @InjectRepository(Participant, PIVOTAL_DB_WRITE_CONNECTION_NAME)
        private readonly writeRepository: Repository<Participant>,
        @InjectRepository(Participant, PIVOTAL_DB_READ_CONNECTION_NAME)
        private readonly readRepository: Repository<Participant>,
    ) {
    }

    transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
        return this.writeRepository.manager.transaction('READ COMMITTED', work);
    }

    async save(entity: Participant, manager?: EntityManager): Promise<Participant> {
        return this.getRepository(DbTarget.Write, manager).save(entity);
    }

    async findById(id: string, target: DbTarget = DbTarget.Read): Promise<Participant | null> {
        return this.getRepository(target).findOne({where: {id}});
    }

    async findByName(
        name: string, target: DbTarget = DbTarget.Read, manager?: EntityManager, lock?: 'pessimistic_write' | 'pessimistic_read',
    ): Promise<Participant | null> {
        return this.getRepository(target, manager).findOne({where: {name}, lock: lock == null ? undefined : {mode: lock}});
    }

    async findAll(target: DbTarget = DbTarget.Read): Promise<Participant[]> {
        return this.getRepository(target).find();
    }

    private getRepository(target: DbTarget, manager?: EntityManager): Repository<Participant> {
        if (manager != null) {
            return manager.getRepository(Participant);
        }

        if (target === DbTarget.Write) {
            return this.writeRepository;
        }

        return this.readRepository;
    }
}
