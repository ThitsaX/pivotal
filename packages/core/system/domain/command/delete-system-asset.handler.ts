// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {SystemAssetService} from '../component';
import {DeleteSystemAssetCommand} from './delete-system-asset.command';

@CommandHandler(DeleteSystemAssetCommand)
export class DeleteSystemAssetHandler implements ICommandHandler<DeleteSystemAssetCommand, void> {
    constructor(
        @Inject(SystemAssetService)
        private readonly service: SystemAssetService,
    ) {
    }

    async execute(command: DeleteSystemAssetCommand): Promise<void> {
        await this.service.deleteMany(command.input.assetKeys);
    }
}
