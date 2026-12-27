// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Injectable, OnModuleDestroy} from '@nestjs/common';
import {DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client} from '@aws-sdk/client-s3';
import {Ulid} from '@shared/ulid';
import {SystemAssetKey} from '../model';
import {SystemAssetStorageSettings} from './system-asset-storage-settings';

const folders: Record<SystemAssetKey, string> = {
    [SystemAssetKey.PORTAL_LOGO]: 'portal-logo',
    [SystemAssetKey.PORTAL_FAVICON]: 'portal-favicon',
};

const extensions = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/x-icon': 'ico',
    'image/vnd.microsoft.icon': 'ico',
};

@Injectable()
export class S3SystemAssetStorage implements OnModuleDestroy {

    private readonly client: S3Client | null;

    constructor(private readonly settings: SystemAssetStorageSettings) {
        this.client = settings.enabled && settings.bucket.trim()
            ? new S3Client(settings.clientOptions)
            : null;
    }

    get enabled(): boolean {
        return this.client !== null;
    }

    async upload(assetKey: SystemAssetKey, bytes: Buffer, contentType: keyof typeof extensions): Promise<string> {
        const client = this.requireClient();
        const key = this.buildObjectKey(assetKey, contentType);
        await client.send(new PutObjectCommand({
            Bucket: this.settings.bucket,
            Key: key,
            Body: bytes,
            ContentType: contentType,
            ContentLength: bytes.length,
        }));
        return key;
    }

    async download(key: string): Promise<Buffer> {
        const client = this.requireClient();
        this.validateObjectKey(key);
        const output = await client.send(new GetObjectCommand({
            Bucket: this.settings.bucket,
            Key: key,
        }));
        if (!output.Body) {
            throw new Error('System asset has no body.');
        }
        return Buffer.from(await output.Body.transformToByteArray());
    }

    async delete(key: string): Promise<void> {
        const client = this.requireClient();
        this.validateObjectKey(key);
        await client.send(new DeleteObjectCommand({
            Bucket: this.settings.bucket,
            Key: key,
        }));
    }

    onModuleDestroy(): void {
        this.client?.destroy();
    }

    private requireClient(): S3Client {
        if (!this.client) {
            throw new Error('System asset storage is disabled.');
        }
        return this.client;
    }

    private buildObjectKey(assetKey: SystemAssetKey, contentType: keyof typeof extensions): string {
        return `${this.settings.prefix}${folders[assetKey]}/${Ulid.generate()}.${extensions[contentType]}`;
    }

    private validateObjectKey(key: string): void {
        // Stored keys can use a previous prefix after a configuration change.
        const [name, folder] = key.split('/').reverse();
        if (!name || !Object.values(folders).includes(folder)) {
            throw new Error('Invalid system asset object key.');
        }
    }
}
