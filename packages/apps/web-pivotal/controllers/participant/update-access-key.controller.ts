// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAction, ActivityAuditContext} from '@core/audit/activity';
import {Body, Controller, Inject, Put} from '@nestjs/common';
import {CommandBus} from '@nestjs/cqrs';
import {IsNotEmpty, IsString} from 'class-validator';
import {PermissionKey, RequiresPermission} from '@core/auth/domain';
import {AuditAction, AuditContext} from '../../activity-audit/activity-audit-route';
import {UpdateAccessKeyCommand} from '@core/participant/domain';

export class UpdateAccessKeyRequest {

    @IsString()
    @IsNotEmpty()
    name!: string;

    @IsString()
    @IsNotEmpty()
    accessPublicKey!: string;
}

@Controller('participant')
export class UpdateAccessKeyController {

    constructor(
        @Inject(CommandBus)
        private readonly commandBus: CommandBus,
    ) {
    }

    @Put('access-key')
    @AuditAction(ActivityAction.AccessKeyUpdate)
    @RequiresPermission(PermissionKey.PARTICIPANT_ACCESS_KEY_UPDATE)
    async updateAccessKey(
        @Body() request: UpdateAccessKeyRequest,
        @AuditContext() audit?: ActivityAuditContext,
    ): Promise<UpdateAccessKeyCommand.Output> {
        return this.commandBus.execute(
            new UpdateAccessKeyCommand(
                new UpdateAccessKeyCommand.Input(
                    request.name,
                    request.accessPublicKey,
                    audit,
                ),
            ),
        );
    }
}
