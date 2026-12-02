// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {BadRequestException, ConflictException, Inject} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {DbTarget} from '@shared/typeorm';
import {adminError, AdminErrorCode} from '../error';
import {User} from '../model';
import {RoleRepository, UserRepository} from '../repository';
import {PasswordService, TempPasswordService, UserManagementPolicy} from '../service';
import {CreateUserCommand} from './create-user.command';

@CommandHandler(CreateUserCommand)
export class CreateUserHandler implements ICommandHandler<CreateUserCommand, CreateUserCommand.Output> {

    constructor(
        @Inject(UserRepository)
        private readonly userRepository: UserRepository,
        @Inject(RoleRepository)
        private readonly roleRepository: RoleRepository,
        @Inject(PasswordService)
        private readonly passwordService: PasswordService,
        @Inject(TempPasswordService)
        private readonly tempPasswordService: TempPasswordService,
        @Inject(UserManagementPolicy)
        private readonly userManagementPolicy: UserManagementPolicy,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: CreateUserCommand): Promise<CreateUserCommand.Output> {

        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.UserCreate);
        return this.auditWriter.transaction(audit, async (manager) => {
            const {actingUserId, email, roleId, fspId} = command.input;
            const context = await this.userManagementPolicy.resolveManagementContext(actingUserId, manager);

            const role = await this.roleRepository.findById(roleId, DbTarget.Write, manager, 'pessimistic_read');

            if (role == null) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_ROLE_NOT_FOUND));
            }

            await this.userManagementPolicy.assertCanAssignRole(context, role);

            const requestedFspId = fspId != null && fspId.trim().length > 0 ? fspId.trim() : null;
            const effectiveFspId = this.userManagementPolicy.resolveCreateFspId(context, requestedFspId);

            if (role.scope === 'HUB' && effectiveFspId != null) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_ADMIN_FORBIDS_FSP_ID));
            }

            if (role.scope === 'DFSP' && effectiveFspId == null) {
                throw new BadRequestException(adminError(AdminErrorCode.USER_DFSP_REQUIRES_FSP_ID));
            }

            const existing = await this.userRepository.findByEmail(email, DbTarget.Write, manager);

            if (existing != null) {
                throw new ConflictException(adminError(AdminErrorCode.USER_EMAIL_TAKEN));
            }

            const tempPassword = this.tempPasswordService.generate();
            const passwordHash = await this.passwordService.hash(tempPassword);

            const user = new User(email, passwordHash, role.id, effectiveFspId, true);
            const saved = await this.userRepository.save(user, manager);
            audit.target(saved.id, saved.fspId);
            await this.auditWriter.insert(audit, {
                outcome: 'SUCCESS',
                changes: {
                    before: null,
                    after: {
                        email: saved.email,
                        role: role.code,
                        fspId: saved.fspId,
                        isActive: saved.isActive,
                        mustChangePassword: saved.mustChangePassword,
                    },
                    redactedFields: ['password'],
                },
            }, manager);

            return new CreateUserCommand.Output(saved, role, tempPassword);
        });
    }
}