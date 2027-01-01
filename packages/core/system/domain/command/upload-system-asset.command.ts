// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {SystemAssetKey} from '../model';

export class UploadSystemAssetCommand {
    constructor(public readonly input: UploadSystemAssetCommand.Input) {
    }
}

export namespace UploadSystemAssetCommand {
    export class Input {
        constructor(
            public readonly assetKey: SystemAssetKey,
            public readonly fileName: string,
            public readonly bytes: Buffer,
            public readonly userId: string,
            public readonly generateFavicon: boolean = false,
        ) {
        }
    }
}
