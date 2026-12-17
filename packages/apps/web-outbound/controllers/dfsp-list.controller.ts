// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { Controller, Get, Headers, Inject, Param } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { Dfsp, DfspListWithCountResponse, GetDfspListByUsecaseQuery, GetDfspListQuery } from '@core/outbound/domain';
import { ParticipantGroupVisibility, Public } from '../component';

@Public()
@Controller()
export class DfspListController {

    constructor(
        @Inject(QueryBus)
        private readonly queryBus: QueryBus,
        @Inject(ParticipantGroupVisibility)
        private readonly visibility: ParticipantGroupVisibility,
    ) {
    }

    @Get('dfsps-with-prefixes-and-count/:usecase')
    async getDfspListWithCountByUsecase(
        @Param('usecase') usecase: string,
        @Headers('fspiop-source') source?: string,
    ): Promise<DfspListWithCountResponse> {
        const dfspList = await this.queryBus.execute(
            new GetDfspListByUsecaseQuery(usecase),
        );

        return DfspListController.withCount(this.visibility.filter(dfspList, source));
    }

    @Get('dfsps-with-prefixes-and-count')
    async getDfspListWithCount(@Headers('fspiop-source') source?: string): Promise<DfspListWithCountResponse> {
        const dfspList = await this.queryBus.execute(
            new GetDfspListQuery(),
        );

        return DfspListController.withCount(this.visibility.filter(dfspList, source));
    }

    @Get('dfsp-list-with-prefixes-by-usecase/:usecase')
    async getDfspListByUsecase(
        @Param('usecase') usecase: string,
        @Headers('fspiop-source') source?: string,
    ): Promise<GetDfspListByUsecaseQuery.Output> {
        const list = await this.queryBus.execute(
            new GetDfspListByUsecaseQuery(usecase),
        );
        return this.visibility.filter(list, source);
    }

    @Get('dfsp-list-with-prefixes')
    async getDfspList(@Headers('fspiop-source') source?: string): Promise<GetDfspListQuery.Output> {
        const list = await this.queryBus.execute(
            new GetDfspListQuery(),
        );
        return this.visibility.filter(list, source);
    }

    private static withCount(dfspList: Dfsp[]): DfspListWithCountResponse {
        return {
            totalNumberOfDfsp: dfspList.length,
            dfspList,
        };
    }
}
