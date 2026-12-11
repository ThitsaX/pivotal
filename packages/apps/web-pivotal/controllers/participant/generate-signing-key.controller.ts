// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {Body, Controller, Post} from '@nestjs/common';
import {Type} from 'class-transformer';
import {IsInt} from 'class-validator';
import {PermissionKey, RequiresPermission} from '@core/auth/domain';
import {PivotalException} from '@shared/foundation';
import {AuditAction, AuditContext} from '../../activity-audit/activity-audit-route';
import {RsaKeyPair} from '@shared/security/component/key/rsa-key-pair';

export class GenerateSigningKeyRequest {

    @Type(() => Number)
    @IsInt()
    size!: number;
}

export class GenerateSigningKeyResponse {

    publicKey!: string;

    privateKey!: string;
}

@Controller('participant')
export class GenerateSigningKeyController {

    private static readonly SUPPORTED_KEY_SIZES = new Set<number>([2048, 4096]);

    constructor(private readonly auditWriter: ActivityAuditWriter) {
    }

    @Post('signing-key')
    @AuditAction(ActivityAction.SigningKeyGenerate)
    @RequiresPermission(PermissionKey.PARTICIPANT_SIGNING_KEYS_UPDATE)
    async generateSigningKey(
        @Body() request: GenerateSigningKeyRequest,
        @AuditContext() audit?: ActivityAuditContext,
    ): Promise<GenerateSigningKeyResponse> {
        const size = Number(request.size);

        if (!GenerateSigningKeyController.SUPPORTED_KEY_SIZES.has(size)) {
            throw new PivotalException('INVALID_KEY_SIZE', 'Signing key size must be 2048 or 4096.');
        }

        const keyPair = RsaKeyPair.generate(size);
        const response = new GenerateSigningKeyResponse();

        response.publicKey = keyPair.publicKey.toBuffer().toString('utf-8');
        response.privateKey = keyPair.privateKey.toBuffer().toString('utf-8');

        await this.auditWriter.record(audit ?? new ActivityAuditContext(ActivityAction.SigningKeyGenerate), {
            outcome: 'SUCCESS',
            changes: {before: null, after: {size}, redactedFields: ['jwsPrivateKey']},
        });
        return response;
    }
}
