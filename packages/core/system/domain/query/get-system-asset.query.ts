// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import type {SystemAssetContent} from '../component';
import {SystemAssetKey} from '../model';

export class GetSystemAssetQuery {
    constructor(public readonly input: GetSystemAssetQuery.Input) {
    }
}

export namespace GetSystemAssetQuery {
    export class Input {
        constructor(public readonly assetKey: SystemAssetKey) {
        }
    }

    export type Output = SystemAssetContent | null;
}
