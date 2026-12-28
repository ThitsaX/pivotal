// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {SystemAssetImageProcessor, SystemAssetService} from '../component';
import {UploadSystemAssetCommand} from './upload-system-asset.command';

@CommandHandler(UploadSystemAssetCommand)
export class UploadSystemAssetHandler implements ICommandHandler<UploadSystemAssetCommand, void> {
    constructor(
        @Inject(SystemAssetImageProcessor)
        private readonly processor: SystemAssetImageProcessor,
        @Inject(SystemAssetService)
        private readonly service: SystemAssetService,
    ) {
    }

    async execute(command: UploadSystemAssetCommand): Promise<void> {
        const {assetKey, fileName, bytes, userId, generateFavicon} = command.input;
        const asset = await this.processor.validate(assetKey, bytes);
        const assets = [{...asset, fileName}];

        if (generateFavicon) {
            const favicon = await this.processor.generateFavicon(asset);
            assets.push({...favicon, fileName: 'favicon.png'});
        }

        await this.service.saveMany(assets, userId);
    }
}
