// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {SystemAssetKey} from '../model';

export class DeleteSystemAssetCommand {
    constructor(public readonly input: DeleteSystemAssetCommand.Input) {
    }
}

export namespace DeleteSystemAssetCommand {
    export class Input {
        constructor(public readonly assetKeys: readonly SystemAssetKey[]) {
        }
    }
}
