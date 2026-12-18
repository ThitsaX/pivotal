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
} from '@nestjs/common';
import {CommandBus, QueryBus} from '@nestjs/cqrs';
import {
    GetRequestToPayQuery,
    PostRequestToPayCommand,
    RequestToPayRequest,
    RequestToPayResponse,
} from '@core/outbound/domain';
import {FspiopErrors, FspiopException, FspiopHeaders} from '@shared/fspiop';
import {MdcContext} from '@shared/foundation';
import {SignedGet} from '../component/signed-transfer-status.decorator';

const ULID = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

@Controller('secured/requesttopay')
export class RequestToPayController {

    private readonly logger = new Logger(RequestToPayController.name);

    constructor(
        @Inject(CommandBus)
        private readonly commandBus: CommandBus,
        @Inject(QueryBus)
        private readonly queryBus: QueryBus,
    ) {
    }

    private static toSource(source: string | undefined, request: RequestToPayRequest): string {
        const normalizedSource = source?.trim();
        const payeeFsp = request.payee?.fspId?.trim();

        if (
            normalizedSource != null
            && normalizedSource.length > 0
            && payeeFsp != null
            && payeeFsp.length > 0
            && normalizedSource !== payeeFsp
        ) {
            throw new FspiopException(
                FspiopErrors.PAYEE_PERMISSION_ERROR,
                `fspiop-source '${normalizedSource}' is not authorized to act for payee FSP '${payeeFsp}'.`,
            );
        }

        if (normalizedSource != null && normalizedSource.length > 0) {
            return normalizedSource;
        }

        if (payeeFsp == null || payeeFsp.length === 0) {
            throw new FspiopException(
                FspiopErrors.MISSING_MANDATORY_ELEMENT,
                'fspiop-source header or request.payee.fspId is required.',
            );
        }

        return payeeFsp;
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
        @Body() request: RequestToPayRequest,
    ): Promise<RequestToPayResponse> {
        const payeeFsp = RequestToPayController.toSource(source, request);

        return MdcContext.run({[MdcContext.ID_VALUE]: request.payee?.idValue}, async () => {
            const output: PostRequestToPayCommand.Output = await this.commandBus.execute(
                new PostRequestToPayCommand(
                    new PostRequestToPayCommand.Input(payeeFsp, request),
                ),
            );

            return MdcContext.runIsolated(
                {[MdcContext.TRANSFER_ID]: output.response.transactionRequestId},
                () => {
                    this.logger.log(
                        `Post RequestToPay Response for ${output.response.transactionRequestId}`
                        + ` : ${JSON.stringify(output.response)}`,
                    );
                    return output.response;
                },
            );
        });
    }

    @Get(':transactionRequestId')
    @SignedGet()
    async get(
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) source: string | undefined,
        @Param('transactionRequestId') rawTransactionRequestId: string,
    ): Promise<RequestToPayResponse> {
        const payeeFsp = RequestToPayController.requireSource(source);
        const transactionRequestId = RequestToPayController.toTransactionRequestId(
            rawTransactionRequestId,
        );

        return MdcContext.run(
            {[MdcContext.TRANSFER_ID]: transactionRequestId},
            async () => {
                const output: GetRequestToPayQuery.Output = await this.queryBus.execute(
                    new GetRequestToPayQuery(
                        new GetRequestToPayQuery.Input(payeeFsp, transactionRequestId),
                    ),
                );

                this.logger.log(
                    `Get RequestToPay Response for ${transactionRequestId}`
                    + ` : ${JSON.stringify(output.response)}`,
                );
                return output.response;
            },
        );
    }
}
