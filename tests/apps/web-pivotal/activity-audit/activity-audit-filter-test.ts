// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {AddressInfo} from 'node:net';
import {it} from 'node:test';
import {Body, Controller, Post, ValidationPipe} from '@nestjs/common';
import {APP_FILTER, APP_GUARD} from '@nestjs/core';
import {Test} from '@nestjs/testing';
import {IsString} from 'class-validator';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {Public, RequiresPermission, RoleRepository, TokenService, UserRepository} from '@core/auth/domain';
import {AuditAction} from '../../../../packages/apps/web-pivotal/activity-audit/activity-audit-route';
import {ActivityAuditExceptionFilter} from '../../../../packages/apps/web-pivotal/activity-audit/activity-audit-exception.filter';
import {JwtAuthGuard, PermissionsGuard} from '../../../../packages/apps/web-pivotal/guards';

class LoginBody {
    @IsString()
    email!: string;
}

@Controller()
class AuditedController {
    executed = 0;

    @Post('role')
    @RequiresPermission('admin.roles.manage')
    @AuditAction(ActivityAction.RoleCreate)
    create(): void {
        this.executed++;
    }

    @Post('login')
    @Public()
    @AuditAction(ActivityAction.Login)
    login(@Body() _body: LoginBody): void {
        this.executed++;
    }
}

it('records guard and validation failures once and preserves the HTTP error contract', async () => {
    const events: {context: ActivityAuditContext; result: Parameters<ActivityAuditWriter['record']>[1]}[] = [];
    const module = await Test.createTestingModule({
        controllers: [AuditedController],
        providers: [
            {provide: APP_GUARD, useClass: JwtAuthGuard},
            {provide: APP_GUARD, useClass: PermissionsGuard},
            {provide: APP_FILTER, useClass: ActivityAuditExceptionFilter},
            {provide: TokenService, useValue: {verifyAccessToken: () => ({sub: '123', permissions: [], iat: 1})}},
            {provide: UserRepository, useValue: {findById: () => ({id: '123', roleId: '456', isActive: true, fspId: 'orange'})}},
            {provide: RoleRepository, useValue: {findById: () => ({scope: 'DFSP'})}},
            {
                provide: ActivityAuditWriter,
                useValue: {record: (context: ActivityAuditContext, result: Parameters<ActivityAuditWriter['record']>[1]) =>
                    events.push({context, result})},
            },
        ],
    }).compile();
    const app = module.createNestApplication({logger: false});
    app.useGlobalPipes(new ValidationPipe());
    try {
        await app.listen(0, '127.0.0.1');
        const {port} = app.getHttpServer().address() as AddressInfo;
        const origin = `http://127.0.0.1:${port}`;
        const denied = await fetch(origin + '/role', {method: 'POST', headers: {Authorization: 'Bearer fixture'}});
        assert.equal(denied.status, 403);
        assert.deepEqual(await denied.json(), {code: 'AUTH_FORBIDDEN', message: 'Permission denied.'});

        const invalid = await fetch(origin + '/login', {
            method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({email: 5}),
        });
        assert.equal(invalid.status, 400);
        const error = await invalid.json() as {code: string};
        assert.equal(error.code, 'BAD_REQUEST');
        assert.equal(app.get(AuditedController).executed, 0);
        assert.deepEqual(events.map(({context, result}) => [context.action, context.actor, result]), [
            [ActivityAction.RoleCreate, {userId: '123', fspId: 'orange'}, {outcome: 'DENIED', errorCode: 'AUTH_FORBIDDEN'}],
            [ActivityAction.Login, null, {outcome: 'FAILURE', errorCode: 'BAD_REQUEST'}],
        ]);
    } finally {
        await app.close();
    }
});
