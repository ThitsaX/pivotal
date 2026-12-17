// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ConflictException, Inject, NotFoundException} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {adminError, AdminErrorCode} from '../error';
import {RoleRepository, UserRepository} from '../repository';
import {DeleteRoleCommand} from './delete-role.command';

@CommandHandler(DeleteRoleCommand)
export class DeleteRoleHandler implements ICommandHandler<DeleteRoleCommand, DeleteRoleCommand.Output> {

    constructor(
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        @Inject(UserRepository)
        private readonly userRepository: UserRepository,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: DeleteRoleCommand): Promise<DeleteRoleCommand.Output> {

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.RoleDelete);
        return this.auditWriter.transaction(audit, async (manager) => {
            const {roleId} = command.input;

            const role = await this.roleRepository.findById(roleId, DbTarget.Write, manager, 'pessimistic_write');

            if (role == null) {
                throw new NotFoundException(adminError(AdminErrorCode.ROLE_NOT_FOUND));
            }

            audit.target(role.id);
            if (role.isSystem) {
                throw new ConflictException(adminError(AdminErrorCode.ROLE_IS_SYSTEM));
            }

            const inUse = await this.userRepository.countByRoleId(role.id, DbTarget.Write, manager);

            if (inUse > 0) {
                throw new ConflictException(adminError(AdminErrorCode.ROLE_IN_USE));
            }

            await this.roleRepository.delete(role.id, manager);
            await this.auditWriter.insert(audit, {
                outcome: 'SUCCESS', changes: {
                    before: {code: role.code, name: role.name, scope: role.scope},
                    after: null,
                    redactedFields: role.description == null ? [] : ['description'],
                },
            }, manager);

            return new DeleteRoleCommand.Output(true);
        });
    }
}
