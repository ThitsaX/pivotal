// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import * as assert from 'node:assert/strict';
import {describe, it, TestContext} from 'node:test';
import {BadRequestException, InternalServerErrorException, Logger, NotFoundException} from '@nestjs/common';
import {CommandBus, QueryBus} from '@nestjs/cqrs';
import type {Express, Response} from 'express';
import {AccessTokenClaims, PermissionKey, REQUIRES_PERMISSION_KEY} from '@core/auth/domain';
import {
    DeleteSystemAssetCommand, GetSystemAssetQuery, GetSystemAssetVersionsQuery, SystemAssetKey, UploadSystemAssetCommand,
} from '@core/system/domain';
import {SystemAssetsController} from '../../../../../packages/apps/web-pivotal/controllers/system/system-assets.controller';

const {PORTAL_LOGO, PORTAL_FAVICON} = SystemAssetKey;
const file = {originalname: 'logo.png', buffer: Buffer.from('image')} as Express.Multer.File;
const claims = {sub: 'admin-1'} as AccessTokenClaims;

function setup(t: TestContext, result: unknown = null) {
    const query = t.mock.fn(async (_query: unknown) => result);
    const command = t.mock.fn(async (_command: unknown) => {});
    const controller = new SystemAssetsController(
        {execute: query} as unknown as QueryBus,
        {execute: command} as unknown as CommandBus,
    );
    return {controller, query, command};
}

describe('SystemAssetsController', () => {
    it('returns the current asset versions from the query bus', async t => {
        const result = {enabled: true, versions: {PORTAL_LOGO: 'v1', PORTAL_FAVICON: null}};
        const {controller, query} = setup(t, result);

        assert.equal(await controller.getVersions(), result);
        assert.ok(query.mock.calls[0].arguments[0] instanceof GetSystemAssetVersionsQuery);
    });

    it('sends the requested image with private caching for a versioned URL', async t => {
        const {controller, query} = setup(t, {bytes: file.buffer, contentType: 'image/png'});
        const headers = new Map<string, string>();
        const send = t.mock.fn();
        const response = {setHeader: headers.set.bind(headers), send} as unknown as Response;

        await controller.get(PORTAL_LOGO, 'v1', response);

        assert.deepEqual(query.mock.calls[0].arguments[0], new GetSystemAssetQuery(new GetSystemAssetQuery.Input(PORTAL_LOGO)));
        assert.equal(headers.get('Content-Type'), 'image/png');
        assert.equal(headers.get('Cache-Control'), 'private, max-age=31536000, immutable');
        assert.deepEqual(send.mock.calls[0].arguments, [file.buffer]);
    });

    it('returns 404 when the custom asset is unavailable', async t => {
        const {controller} = setup(t);

        await assert.rejects(controller.get(PORTAL_FAVICON, undefined, {} as Response), NotFoundException);
    });

    it('passes the uploaded logo, authenticated user ID and favicon flag to the command', async t => {
        const {controller, command} = setup(t);

        await controller.upload(PORTAL_LOGO, {generateFavicon: 'true'}, file, claims);

        const input = new UploadSystemAssetCommand.Input(PORTAL_LOGO, file.originalname, file.buffer, claims.sub, true);
        assert.deepEqual(command.mock.calls[0].arguments, [new UploadSystemAssetCommand(input)]);
    });

    it('rejects an upload without a file', async t => {
        const {controller, command} = setup(t);

        await assert.rejects(controller.upload(PORTAL_LOGO, {}, undefined, claims), BadRequestException);
        assert.equal(command.mock.callCount(), 0);
    });

    it('rejects favicon generation from a favicon upload', async t => {
        const {controller, command} = setup(t);

        await assert.rejects(controller.upload(PORTAL_FAVICON, {generateFavicon: 'true'}, file, claims), BadRequestException);
        assert.equal(command.mock.callCount(), 0);
    });

    it('deletes only the requested asset', async t => {
        const {controller, command} = setup(t);

        await controller.remove(PORTAL_LOGO);

        const input = new DeleteSystemAssetCommand.Input([PORTAL_LOGO]);
        assert.equal(command.mock.callCount(), 1);
        assert.deepEqual(command.mock.calls[0].arguments, [new DeleteSystemAssetCommand(input)]);
    });

    it('requires the appearance update permission only on upload and delete', () => {
        const {upload, remove, get, getVersions} = SystemAssetsController.prototype;
        assert.equal(Reflect.getMetadata(REQUIRES_PERMISSION_KEY, upload), PermissionKey.SETTINGS_APPEARANCE_UPDATE);
        assert.equal(Reflect.getMetadata(REQUIRES_PERMISSION_KEY, remove), PermissionKey.SETTINGS_APPEARANCE_UPDATE);
        assert.equal(Reflect.getMetadata(REQUIRES_PERMISSION_KEY, get), undefined);
        assert.equal(Reflect.getMetadata(REQUIRES_PERMISSION_KEY, getVersions), undefined);
    });

    it('hides internal details when upload or delete fails unexpectedly', async t => {
        const {controller, command} = setup(t);
        t.mock.method(Logger.prototype, 'error', () => {});
        command.mock.mockImplementation(async () => { throw new Error('Private database details'); });

        function isSafeError(error: unknown): boolean {
            assert.ok(error instanceof InternalServerErrorException);
            assert.doesNotMatch(JSON.stringify(error.getResponse()), /Private database details/);
            return true;
        }

        await assert.rejects(controller.upload(PORTAL_LOGO, {}, file, claims), isSafeError);
        await assert.rejects(controller.remove(PORTAL_LOGO), isSafeError);
    });
});
