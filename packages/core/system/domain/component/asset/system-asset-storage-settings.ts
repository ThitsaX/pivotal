// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import type {S3ClientConfig} from '@aws-sdk/client-s3';

export class SystemAssetStorageSettings {

    constructor(
        public readonly enabled: boolean,
        public readonly bucket: string,
        public readonly clientOptions: S3ClientConfig,
        public readonly prefix: string = '',
    ) {
        const folder = prefix.trim().replace(/^\/+|\/+$/g, '') || 'system-assets';
        this.prefix = folder + '/';
    }
}
