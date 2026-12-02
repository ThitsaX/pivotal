// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {BadRequestException, ConflictException, Inject, NotFoundException} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {adminError, AdminErrorCode} from '../error';
import {RoleRepository, RoleUpdate} from '../repository';
import {UpdateRoleCommand} from './update-role.command';

@CommandHandler(UpdateRoleCommand)
export class UpdateRoleHandler implements ICommandHandler<UpdateRoleCommand, UpdateRoleCommand.Output> {

    constructor(
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: UpdateRoleCommand): Promise<UpdateRoleCommand.Output> {

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.RoleUpdate);
        return this.auditWriter.transaction(audit, async (manager) => {
            const {roleId, name, description} = command.input;

            const role = await this.roleRepository.findById(roleId, DbTarget.Write, manager, 'pessimistic_write');

            if (role == null) {
                throw new NotFoundException(adminError(AdminErrorCode.ROLE_NOT_FOUND));
            }

            audit.target(role.id);
            const before = {code: role.code, name: role.name, scope: role.scope};
            const oldDescription = role.description;
            const patch: RoleUpdate = {};

            if (name !== undefined) {
                const normalizedName = name.trim();

                if (normalizedName.length === 0) {
                    throw new BadRequestException(adminError(AdminErrorCode.ROLE_NAME_REQUIRED));
                }

                const existingName = await this.roleRepository.findByName(normalizedName, DbTarget.Write, manager);

                if (existingName != null && existingName.id !== role.id) {
                    throw new ConflictException(adminError(AdminErrorCode.ROLE_NAME_TAKEN));
                }

                patch.name = normalizedName;
            }

            if (description !== undefined) {
                patch.description = description;
            }

            if (Object.keys(patch).length > 0) {
                await this.roleRepository.update(role.id, patch, manager);
            }

            const refreshed = (await this.roleRepository.findById(role.id, DbTarget.Write, manager))!;
            await this.auditWriter.insert(audit, {
                outcome: 'SUCCESS',
                changes: {
                    before, after: {code: refreshed.code, name: refreshed.name, scope: refreshed.scope},
                    redactedFields: oldDescription === refreshed.description ? [] : ['description'],
                },
            }, manager);

            return new UpdateRoleCommand.Output(refreshed);
        });
    }
}
