// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
/// <reference types="multer" />

import {
    BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, HttpException, HttpStatus, Inject,
    InternalServerErrorException, Logger, NotFoundException, Param, ParseEnumPipe, Put, Query, Res,
    UploadedFile, UseInterceptors,
} from '@nestjs/common';
import {CommandBus, QueryBus} from '@nestjs/cqrs';
import {FileInterceptor} from '@nestjs/platform-express';
import {IsIn, IsOptional} from 'class-validator';
import type {Express, Response} from 'express';
import {AccessTokenClaims, PermissionKey, RequiresPermission} from '@core/auth/domain';
import {
    DeleteSystemAssetCommand, GetSystemAssetQuery, GetSystemAssetVersionsQuery, SystemAssetKey, UploadSystemAssetCommand,
} from '@core/system/domain';
import {AuthUser} from '../../decorators';

export class UploadSystemAssetRequest {
    @IsOptional()
    @IsIn(['true', 'false'])
    generateFavicon?: string;
}

@Controller('system-assets')
export class SystemAssetsController {
    private readonly logger = new Logger(SystemAssetsController.name);

    constructor(
        @Inject(QueryBus) private readonly queryBus: QueryBus,
        @Inject(CommandBus) private readonly commandBus: CommandBus,
    ) {
    }

    @Get('versions')
    @Header('Cache-Control', 'no-store')
    getVersions(): Promise<GetSystemAssetVersionsQuery.Output> {
        return this.queryBus.execute(new GetSystemAssetVersionsQuery());
    }

    @Get(':assetKey')
    @Header('Cache-Control', 'no-store')
    async get(
        @Param('assetKey', new ParseEnumPipe(SystemAssetKey)) assetKey: SystemAssetKey,
        @Query('v') version: string | undefined,
        @Res() response: Response,
    ): Promise<void> {
        const asset = await this.queryBus.execute<GetSystemAssetQuery, GetSystemAssetQuery.Output>(
            new GetSystemAssetQuery(new GetSystemAssetQuery.Input(assetKey)),
        );
        if (!asset) {
            throw new NotFoundException({
                code: 'SYSTEM_ASSET_NOT_FOUND',
                message: 'Custom system asset is unavailable.',
            });
        }

        // The version changes the browser cache key. Always serve the current asset.
        if (typeof version === 'string' && version.trim()) {
            response.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
        }
        response.setHeader('Content-Type', asset.contentType);
        response.send(asset.bytes);
    }

    @Put(':assetKey')
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequiresPermission(PermissionKey.SETTINGS_APPEARANCE_UPDATE)
    @UseInterceptors(FileInterceptor('file', {
        // Busboy stops at the limit itself. Allow a logo of exactly 1 MiB.
        limits: {fileSize: 1024 * 1024 + 1, files: 1, fields: 1, fieldSize: 64},
    }))
    async upload(
        @Param('assetKey', new ParseEnumPipe(SystemAssetKey)) assetKey: SystemAssetKey,
        @Body() request: UploadSystemAssetRequest,
        @UploadedFile() file: Express.Multer.File | undefined,
        @AuthUser() claims: AccessTokenClaims,
    ): Promise<void> {
        if (!file) {
            throw new BadRequestException('An image file is required.');
        }
        const generateFavicon = request.generateFavicon === 'true';
        if (generateFavicon && assetKey !== SystemAssetKey.PORTAL_LOGO) {
            throw new BadRequestException('generateFavicon is only supported for PORTAL_LOGO.');
        }

        const input = new UploadSystemAssetCommand.Input(
            assetKey, file.originalname, file.buffer, claims.sub, generateFavicon,
        );
        try {
            await this.commandBus.execute(new UploadSystemAssetCommand(input));
        } catch (error) {
            if (error instanceof HttpException) throw error;
            this.logger.error('System asset upload failed.', error instanceof Error ? error.stack : undefined);
            throw new InternalServerErrorException('Could not save the system asset.');
        }
    }

    @Delete(':assetKey')
    @HttpCode(HttpStatus.NO_CONTENT)
    @RequiresPermission(PermissionKey.SETTINGS_APPEARANCE_UPDATE)
    async remove(
        @Param('assetKey', new ParseEnumPipe(SystemAssetKey)) assetKey: SystemAssetKey,
    ): Promise<void> {
        const input = new DeleteSystemAssetCommand.Input([assetKey]);
        try {
            await this.commandBus.execute(new DeleteSystemAssetCommand(input));
        } catch (error) {
            if (error instanceof HttpException) throw error;
            this.logger.error('System asset deletion failed.', error instanceof Error ? error.stack : undefined);
            throw new InternalServerErrorException('Could not delete the system asset.');
        }
    }
}
