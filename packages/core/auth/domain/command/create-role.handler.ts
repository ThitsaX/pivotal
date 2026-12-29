// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {BadRequestException, ConflictException, Inject} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {adminError, AdminErrorCode} from '../error';
import {Role} from '../model';
import {RoleRepository} from '../repository';
import {CreateRoleCommand} from './create-role.command';

@CommandHandler(CreateRoleCommand)
export class CreateRoleHandler implements ICommandHandler<CreateRoleCommand, CreateRoleCommand.Output> {

    constructor(
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: CreateRoleCommand): Promise<CreateRoleCommand.Output> {

        const {scope, description} = command.input;
        const code = CreateRoleHandler.normalizeCode(command.input.code);
        const name = command.input.name.trim();

        if (code.length === 0) {
            throw new BadRequestException(adminError(AdminErrorCode.ROLE_CODE_REQUIRED));
        }

        if (name.length === 0) {
            throw new BadRequestException(adminError(AdminErrorCode.ROLE_NAME_REQUIRED));
        }

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.RoleCreate);
        return this.auditWriter.transaction(audit, async (manager) => {
            const existing = await this.roleRepository.findByCode(code, DbTarget.Write, manager);

            if (existing != null) {
                throw new ConflictException(adminError(AdminErrorCode.ROLE_CODE_TAKEN));
            }

            const existingName = await this.roleRepository.findByName(name, DbTarget.Write, manager);

            if (existingName != null) {
                throw new ConflictException(adminError(AdminErrorCode.ROLE_NAME_TAKEN));
            }

            const role = new Role(code, name, scope, description, false);
            const saved = await this.roleRepository.save(role, manager);
            audit.target(saved.id);
            await this.auditWriter.insert(audit, {
                outcome: 'SUCCESS',
                changes: {
                    before: null,
                    after: {code: saved.code, name: saved.name, scope: saved.scope},
                    redactedFields: saved.description == null ? [] : ['description'],
                },
            }, manager);

            return new CreateRoleCommand.Output(saved);
        });
    }

    private static normalizeCode(code: string): string {

        return code.trim().replace(/\s+/g, ' ').toUpperCase();
    }
}
