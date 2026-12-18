// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {
    Body,
    Controller,
    Get,
    Headers,
    HttpCode,
    HttpStatus,
    Inject,
    Logger,
    Param,
    Post,
    Put,
} from '@nestjs/common';
import {CommandBus, QueryBus} from '@nestjs/cqrs';
import {
    GetRequestToPayTransferQuery,
    PostRequestToPayTransferCommand,
    PutRequestToPayTransferCommand,
    PutRequestToPayTransferRequest,
    RequestToPayTransferRequest,
    RequestToPayTransferResponse,
    RequestToPayTransferStatusResponse,
} from '@core/outbound/domain';
import {FspiopErrors, FspiopException, FspiopHeaders} from '@shared/fspiop';
import {MdcContext} from '@shared/foundation';
import {SignedGet} from '../component/signed-transfer-status.decorator';

const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

@Controller('secured/requesttopaytransfer')
export class RequestToPayTransferController {

    private readonly logger = new Logger(RequestToPayTransferController.name);

    constructor(
        @Inject(CommandBus)
        private readonly commandBus: CommandBus,
        @Inject(QueryBus)
        private readonly queryBus: QueryBus,
    ) {
    }

    private static requireSource(source: string | undefined): string {
        const normalized = source?.trim();

        if (normalized == null || normalized.length === 0) {
            throw new FspiopException(
                FspiopErrors.MISSING_MANDATORY_ELEMENT,
                'Missing mandatory header: fspiop-source.',
            );
        }

        return normalized;
    }

    private static toTransactionRequestId(value: string | undefined): string {
        if (value == null || !ULID.test(value)) {
            throw new FspiopException(
                FspiopErrors.MALFORMED_SYNTAX,
                'transactionRequestId must be a valid 26-character ULID.',
            );
        }

        return value;
    }

    @Post()
    @HttpCode(HttpStatus.OK)
    async post(
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) source: string | undefined,
        @Body() request: RequestToPayTransferRequest,
    ): Promise<RequestToPayTransferResponse> {
        const payerFsp = RequestToPayTransferController.requireSource(source);

        return MdcContext.run(
            {[MdcContext.TRANSFER_ID]: request.transactionRequestId},
            async () => {
                const output: PostRequestToPayTransferCommand.Output = await this.commandBus.execute(
                    new PostRequestToPayTransferCommand(
                        new PostRequestToPayTransferCommand.Input(payerFsp, request),
                    ),
                );

                return MdcContext.runIsolated(
                    {[MdcContext.TRANSFER_ID]: output.response.transferId},
                    () => {
                        this.logger.log(
                            `Post RequestToPayTransfer Response for ${output.response.transferId}`
                            + ` : ${JSON.stringify(output.response)}`,
                        );
                        return output.response;
                    },
                );
            },
        );
    }

    @Put(':transactionRequestId')
    async put(
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) source: string | undefined,
        @Param('transactionRequestId') rawTransactionRequestId: string,
        @Body() request: PutRequestToPayTransferRequest,
    ): Promise<RequestToPayTransferResponse> {
        const payerFsp = RequestToPayTransferController.requireSource(source);
        const transactionRequestId = RequestToPayTransferController.toTransactionRequestId(
            rawTransactionRequestId,
        );

        return MdcContext.run(
            {[MdcContext.TRANSFER_ID]: transactionRequestId},
            async () => {
                const output: PutRequestToPayTransferCommand.Output = await this.commandBus.execute(
                    new PutRequestToPayTransferCommand(
                        new PutRequestToPayTransferCommand.Input(
                            payerFsp,
                            transactionRequestId,
                            request.acceptQuote,
                        ),
                    ),
                );

                this.logger.log(
                    `Put RequestToPayTransfer Response for ${transactionRequestId}`
                    + ` acceptQuote=${request.acceptQuote}`
                    + ` : ${JSON.stringify(output.response)}`,
                );
                return output.response;
            },
        );
    }

    @Get(':transactionRequestId')
    @SignedGet()
    async get(
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) source: string | undefined,
        @Param('transactionRequestId') rawTransactionRequestId: string,
    ): Promise<RequestToPayTransferStatusResponse> {
        const payerFsp = RequestToPayTransferController.requireSource(source);
        const transactionRequestId = RequestToPayTransferController.toTransactionRequestId(
            rawTransactionRequestId,
        );

        return MdcContext.run(
            {[MdcContext.TRANSFER_ID]: transactionRequestId},
            async () => {
                const output: GetRequestToPayTransferQuery.Output = await this.queryBus.execute(
                    new GetRequestToPayTransferQuery(
                        new GetRequestToPayTransferQuery.Input(payerFsp, transactionRequestId),
                    ),
                );

                this.logger.log(
                    `Get RequestToPayTransfer Response for ${transactionRequestId}`
                    + ` : ${JSON.stringify(output.response)}`,
                );
                return output.response;
            },
        );
    }
}
