// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {SystemAssetKey} from './system-asset-key';

export const SystemAssetFormats = {
    png: {contentType: 'image/png', extension: 'png'},
    jpeg: {contentType: 'image/jpeg', extension: 'jpg'},
    ico: {contentType: 'image/x-icon', extension: 'ico'},
} as const;

type AssetFormat = typeof SystemAssetFormats[keyof typeof SystemAssetFormats];

export type ValidatedAsset = {
    assetKey: SystemAssetKey;
    bytes: Buffer;
} & (AssetFormat | {contentType: 'image/vnd.microsoft.icon'; extension: typeof SystemAssetFormats.ico.extension});
