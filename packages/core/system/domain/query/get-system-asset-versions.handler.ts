// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {IQueryHandler, QueryHandler} from '@nestjs/cqrs';
import {SystemAssetService} from '../component';
import {GetSystemAssetVersionsQuery} from './get-system-asset-versions.query';

@QueryHandler(GetSystemAssetVersionsQuery)
export class GetSystemAssetVersionsHandler
    implements IQueryHandler<GetSystemAssetVersionsQuery, GetSystemAssetVersionsQuery.Output> {
    constructor(@Inject(SystemAssetService) private readonly service: SystemAssetService) {
    }

    execute(): Promise<GetSystemAssetVersionsQuery.Output> {
        return this.service.getVersions();
    }
}
