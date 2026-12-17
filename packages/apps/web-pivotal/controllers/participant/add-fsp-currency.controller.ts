// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAction, ActivityAuditContext} from '@core/audit/activity';
import {Body, Controller, Inject, Post} from '@nestjs/common';
import {CommandBus} from '@nestjs/cqrs';
import {IsEnum, IsNotEmpty, IsString} from 'class-validator';
import {PermissionKey, RequiresPermission} from '@core/auth/domain';
import {AddFspCurrencyCommand} from '@core/participant/domain';
import {AuditAction, AuditContext} from '../../activity-audit/activity-audit-route';
import {Currency, FspiopCurrency} from '@shared/fspiop';

export class AddFspCurrencyRequest {

    @IsString()
    @IsNotEmpty()
    name!: string;

    @IsEnum(Currency)
    currency!: FspiopCurrency;
}

@Controller('participant')
export class AddFspCurrencyController {

    constructor(
        @Inject(CommandBus)
        private readonly commandBus: CommandBus,
    ) {
    }

    @Post('currency')
    @AuditAction(ActivityAction.FspCurrencyAdd)
    @RequiresPermission(PermissionKey.PARTICIPANT_CURRENCY_ADD)
    async addFspCurrency(
        @Body() request: AddFspCurrencyRequest,
        @AuditContext() audit?: ActivityAuditContext,
    ): Promise<AddFspCurrencyCommand.Output> {
        return this.commandBus.execute(
            new AddFspCurrencyCommand(
                new AddFspCurrencyCommand.Input(
                    request.name,
                    request.currency,
                    audit,
                ),
            ),
        );
    }
}
