// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { Body, Controller, Headers, HttpCode, HttpStatus, Inject, Logger, Param, Post, Put } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { Transform } from 'class-transformer';
import { PostSendMoneyCommand, PutAcceptPartyCommand, PutAcceptQuoteCommand, SendMoneyRequest, SendMoneyResponse, } from '@core/outbound/domain';
import { MdcContext } from '@shared/foundation';
import { Extension, ExtensionList, FspiopErrors, FspiopException, FspiopHeaders, FspiopMoney, IsFspiopAmount, } from '@shared/fspiop';
import { Ulid } from "@shared/ulid";
import { IsBoolean, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';
import { AcceptQuoteTestDelay } from '../component/accept-quote-test-delay';

export class PutSendMoneyRequest {
    @IsOptional()
    @Transform(({ value }) => value === true || value === 'true')
    @IsBoolean()
    acceptParty?: boolean;

    @ValidateIf((request: PutSendMoneyRequest) => request.acceptParty === true)
    @Transform(({ value }) => typeof value === 'string' || typeof value === 'number' ? FspiopMoney.normalizeAmount(value) : value)
    @IsFspiopAmount()
    amount?: string;

    @IsOptional()
    extensionList?: Array<Extension> | ExtensionList;


    @IsOptional()
    @Transform(({ value }) => value === true || value === 'true')
    @IsBoolean()
    acceptQuote?: boolean;

    @IsOptional()
    @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
    @IsString()
    @IsNotEmpty()
    @MaxLength(128, {message: 'homeTransactionId must not exceed 128 characters'})
    homeTransactionId?: string;
}

@Controller('secured/sendmoney')
export class SendMoneyController {

    private readonly logger = new Logger(SendMoneyController.name);

    constructor(
        @Inject(CommandBus)
        private readonly commandBus: CommandBus,
        @Inject(AcceptQuoteTestDelay)
        private readonly acceptQuoteTestDelay: AcceptQuoteTestDelay = AcceptQuoteTestDelay.disabled(),
    ) {
    }

    private static toOptionalSource(source: string | undefined): string | undefined {
        const normalizedSource = source?.trim();

        if (normalizedSource != null && normalizedSource.length > 0) {
            return normalizedSource;
        }

        return undefined;
    }

    private static toSource(source: string | undefined, request: SendMoneyRequest): string {
        const normalizedSource = SendMoneyController.toOptionalSource(source);
        const payerFsp = request.from?.fspId?.trim();

        if (normalizedSource != null && payerFsp != null && payerFsp.length > 0 && normalizedSource !== payerFsp) {
            throw new FspiopException(
                FspiopErrors.PAYER_PERMISSION_ERROR,
                `fspiop-source '${normalizedSource}' is not authorized to act for payer FSP '${payerFsp}'.`,
            );
        }

        if (normalizedSource != null) {
            return normalizedSource;
        }

        if (payerFsp == null || payerFsp.length === 0) {
            throw new FspiopException(
                FspiopErrors.MISSING_MANDATORY_ELEMENT,
                'fspiop-source header or request.from.fspId is required.',
            );
        }

        return payerFsp;
    }

    // Accepts the bare array clients send on POST and the wrapped object this leg has always
    // taken, so one payload shape works across both. An empty list is dropped rather than
    // forwarded: FSPIOP requires at least one extension, so an empty one would be rejected by
    // the peer as a malformed quote instead of being ignored as the caller intended.
    private static toExtensionList(
        extensionList: Array<Extension> | ExtensionList | undefined,
    ): ExtensionList | undefined {
        if (extensionList == null) {
            return undefined;
        }

        const extension = Array.isArray(extensionList) ? extensionList : extensionList.extension;

        if (!Array.isArray(extension) || extension.length === 0) {
            return undefined;
        }

        return {extension};
    }

    @Post()
    @HttpCode(HttpStatus.OK)
    async post(
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) source: string,
        @Body() request: SendMoneyRequest,
    ): Promise<SendMoneyResponse> {
        const correlationId = Ulid.generate();
        return MdcContext.run({[MdcContext.ID_VALUE]: request.from?.idValue,}, async () => {
            const payerFsp = SendMoneyController.toSource(source, request);
            const input = new PostSendMoneyCommand.Input(correlationId, payerFsp, request);

            const output: PostSendMoneyCommand.Output = await this.commandBus.execute(
                new PostSendMoneyCommand(input),
            );

            return MdcContext.runIsolated(
                {[MdcContext.TRANSFER_ID]: output.response.transferId},
                () => {
                    this.logger.log(`Post SendMoney Response for TransferId ${output.response.transferId} : ${JSON.stringify(output.response)}`);

                    return output.response;
                },
            );
        });
    }

    @Put(':transferId')
    async put(
        @Headers(FspiopHeaders.Names.FSPIOP_SOURCE) source: string | undefined,
        @Param('transferId') transferId: string,
        @Body() request: PutSendMoneyRequest,
    ): Promise<SendMoneyResponse> {
        return MdcContext.run({[MdcContext.TRANSFER_ID]: transferId}, async () => {
            if (request.acceptParty != null) {
                const output: PutAcceptPartyCommand.Output = await this.commandBus.execute(
                    new PutAcceptPartyCommand(
                        new PutAcceptPartyCommand.Input(
                            transferId,
                            request.acceptParty,
                            request.amount ?? '',
                            SendMoneyController.toExtensionList(request.extensionList),
                            SendMoneyController.toOptionalSource(source),
                        ),
                    ),
                );
                this.logger.log(
                    `Put SendMoney Accept Party Response for TransferId ${transferId} : ${JSON.stringify(output)}`,
                );
                return output.response;
            }

            if (request.acceptQuote != null) {
                const output: PutAcceptQuoteCommand.Output = await this.commandBus.execute(
                    new PutAcceptQuoteCommand(
                        new PutAcceptQuoteCommand.Input(
                            transferId,
                            request.acceptQuote,
                            SendMoneyController.toOptionalSource(source),
                            request.homeTransactionId,
                            SendMoneyController.toExtensionList(request.extensionList),
                        ),
                    ),
                );
                this.logger.log(
                    `Put SendMoney Accept Quote Response for TransferId ${transferId} : ${JSON.stringify(output)}`,
                );

                // The cached payer, not the header: the handler cannot send a transfer without it,
                // and has already refused any fspiop-source that may not act for it.
                const payerFsp = output.response.from?.fspId;

                if (this.acceptQuoteTestDelay.appliesTo(payerFsp)) {
                    this.logger.warn(
                        `TEST delay: holding Accept Quote response for TransferId ${transferId} `
                        + `(payer ${payerFsp}) for ${this.acceptQuoteTestDelay.delayMs} ms.`,
                    );
                    await this.acceptQuoteTestDelay.apply(payerFsp);
                }

                return output.response;
            }

            throw new FspiopException(
                FspiopErrors.MISSING_MANDATORY_ELEMENT,
                {
                    extension: [
                        {
                            key: '',
                            value: 'acceptParty or acceptQuote is required.',
                        },
                    ],
                },
            );
        });
    }
}
