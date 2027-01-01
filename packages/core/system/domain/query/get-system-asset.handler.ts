// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {IQueryHandler, QueryHandler} from '@nestjs/cqrs';
import {SystemAssetService} from '../component';
import {GetSystemAssetQuery} from './get-system-asset.query';

@QueryHandler(GetSystemAssetQuery)
export class GetSystemAssetHandler implements IQueryHandler<GetSystemAssetQuery, GetSystemAssetQuery.Output> {
    constructor(@Inject(SystemAssetService) private readonly service: SystemAssetService) {
    }

    execute(query: GetSystemAssetQuery): Promise<GetSystemAssetQuery.Output> {
        return this.service.get(query.input.assetKey);
    }
}
