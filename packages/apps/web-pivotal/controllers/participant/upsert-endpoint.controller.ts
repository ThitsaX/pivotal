// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAction, ActivityAuditContext} from '@core/audit/activity';
import {Body, Controller, Inject, Put} from '@nestjs/common';
import {CommandBus} from '@nestjs/cqrs';
import {IsNotEmpty, IsString} from 'class-validator';
import {PermissionKey, RequiresPermission} from '@core/auth/domain';
import {AuditAction, AuditContext} from '../../activity-audit/activity-audit-route';
import {UpsertEndpointCommand} from '@core/participant/domain';

export class UpsertEndpointRequest {

    @IsString()
    @IsNotEmpty()
    name!: string;

    @IsString()
    @IsNotEmpty()
    endpoint!: string;
}

@Controller('participant')
export class UpsertEndpointController {

    constructor(
        @Inject(CommandBus)
        private readonly commandBus: CommandBus,
    ) {
    }

    @Put('endpoint')
    @AuditAction(ActivityAction.EndpointUpdate)
    @RequiresPermission(PermissionKey.PARTICIPANT_ENDPOINT_REGISTER)
    async upsertEndpoint(
        @Body() request: UpsertEndpointRequest,
        @AuditContext() audit?: ActivityAuditContext,
    ): Promise<UpsertEndpointCommand.Output> {
        return this.commandBus.execute(
            new UpsertEndpointCommand(
                new UpsertEndpointCommand.Input(
                    request.name,
                    request.endpoint,
                    audit,
                ),
            ),
        );
    }
}
