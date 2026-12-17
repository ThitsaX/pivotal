// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Logger} from '@nestjs/common';
import {FspiopCurrency} from '@shared/fspiop';
import {PivotalException} from '@shared/foundation';
import {CentralLedgerAxios, participantEndpointValue, PARTICIPANT_ENDPOINT_TYPES} from '../component';
import {CentralLedgerException} from '../exception';
import {
    CentralLedgerAccount,
    CentralLedgerParticipant,
    ParticipantIsActive,
    PostInitialPositionAndLimitsRequest,
    PostParticipantsNameAccountsRequest,
    PostParticipantsNameEndpointsRequest,
    PostParticipantsRequest,
    SettlementModel,
    SettlementModelDelay,
    SettlementModelGranularity,
    SettlementModelInterchange,
    SettlementModelLedgerAccountType,
} from '../dto';

export type CentralLedgerWrite = <T>(submit: () => Promise<T>) => Promise<T>;

const directWrite: CentralLedgerWrite = (submit) => submit();

export class CentralLedgerFacade {

    private static readonly HUB_NAME = 'Hub';
    private static readonly POSITION_ACCOUNT_TYPE = 'POSITION';
    private static readonly SETTLEMENT_ACCOUNT_TYPE = 'SETTLEMENT';
    private static readonly NET_DEBIT_CAP_LIMIT_TYPE = 'NET_DEBIT_CAP';
    private static readonly HUB_MULTILATERAL_SETTLEMENT_ACCOUNT_TYPE = 'HUB_MULTILATERAL_SETTLEMENT';
    private static readonly HUB_RECONCILIATION_ACCOUNT_TYPE = 'HUB_RECONCILIATION';
    private static readonly DEFERRED_NET_SETTLEMENT_MODEL_PREFIX = 'DEFERREDNET';

    private readonly logger = new Logger(CentralLedgerFacade.name);

    private static rethrowAsPivotalException(error: unknown): void {
        if (error instanceof PivotalException) {
            throw error;
        }

        if (error instanceof CentralLedgerException) {
            throw new PivotalException(error.code, error.description);
        }
    }

    constructor(
        private readonly centralLedgerAxios: CentralLedgerAxios,
    ) {
    }

    async listAvailableEnums(): Promise<unknown> {
        try {
            return await this.centralLedgerAxios.getEnums();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const stack = error instanceof Error ? error.stack : undefined;

            this.logger.error('listAvailableEnums failed.', stack ?? message);
            CentralLedgerFacade.rethrowAsPivotalException(error);

            throw error;
        }
    }

    async onboardFsp(
        name: string,
        currencies: FspiopCurrency[],
        endpoint: string,
        write: CentralLedgerWrite = directWrite,
    ): Promise<void> {
        try {
            CentralLedgerFacade.validateCurrencies(currencies);

            for (const currency of currencies) {
                await this.addFspCurrency(name, currency, write);
            }

            await this.registerEndpoints(name, endpoint, write);
        } catch (error) {
            this.logger.error('onboardFsp failed.');
            CentralLedgerFacade.rethrowAsPivotalException(error);

            throw error;
        }
    }

    async addFspCurrency(
        name: string,
        currency: FspiopCurrency,
        write: CentralLedgerWrite = directWrite,
    ): Promise<void> {
        try {
            const participant = await write(() => this.centralLedgerAxios.createParticipant(
                CentralLedgerFacade.toCreateParticipantRequest(name, currency),
            ));
            const positionAccount = await this.resolvePositionAccount(name, currency, participant);

            await write(() => this.centralLedgerAxios.updateParticipantAccount(
                name,
                positionAccount.id,
                CentralLedgerFacade.toActiveRequest(),
            ));

            await write(() => this.centralLedgerAxios.createParticipantInitialPositionAndLimits(
                name,
                CentralLedgerFacade.toInitialPositionAndLimitsRequest(currency),
            ));
        } catch (error) {
            this.logger.error('addFspCurrency failed.');
            CentralLedgerFacade.rethrowAsPivotalException(error);

            throw error;
        }
    }

    async createHubMultilateralSettlementAccount(currency: FspiopCurrency): Promise<void> {
        await this.createHubAccount(
            await this.resolveHubParticipantName(),
            currency,
            CentralLedgerFacade.HUB_MULTILATERAL_SETTLEMENT_ACCOUNT_TYPE,
        );
    }

    async createHubReconciliationAccount(currency: FspiopCurrency): Promise<void> {
        await this.createHubAccount(
            await this.resolveHubParticipantName(),
            currency,
            CentralLedgerFacade.HUB_RECONCILIATION_ACCOUNT_TYPE,
        );
    }

    async createDeferredNetSettlementModel(currency: FspiopCurrency, write: CentralLedgerWrite = directWrite): Promise<void> {
        try {
            await write(() => this.centralLedgerAxios.createSettlementModel(
                CentralLedgerFacade.toDeferredNetSettlementModelRequest(currency),
            ));
        } catch (error) {
            this.logger.error('createDeferredNetSettlementModel failed.');
            CentralLedgerFacade.rethrowAsPivotalException(error);

            throw error;
        }
    }

    async addHubCurrency(currency: FspiopCurrency, write: CentralLedgerWrite = directWrite): Promise<void> {
        try {
            const hubParticipantName = await this.resolveHubParticipantName();

            await this.createHubAccount(
                hubParticipantName,
                currency,
                CentralLedgerFacade.HUB_MULTILATERAL_SETTLEMENT_ACCOUNT_TYPE,
                write,
            );
            await this.createHubAccount(
                hubParticipantName,
                currency,
                CentralLedgerFacade.HUB_RECONCILIATION_ACCOUNT_TYPE,
                write,
            );
            await this.createDeferredNetSettlementModel(currency, write);
        } catch (error) {
            this.logger.error('addHubCurrency failed.');
            CentralLedgerFacade.rethrowAsPivotalException(error);

            throw error;
        }
    }

    getParticipant(name: string): Promise<CentralLedgerParticipant> {
        return this.centralLedgerAxios.getParticipant(name);
    }

    getParticipantEndpoints(name: string): Promise<unknown> {
        return this.centralLedgerAxios.getParticipantEndpoints(name);
    }

    async listAllParticipants(): Promise<Array<CentralLedgerParticipant>> {
        try {
            return await this.centralLedgerAxios.getParticipants();
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const stack = error instanceof Error ? error.stack : undefined;

            this.logger.error('listAllParticipants failed.', stack ?? message);
            CentralLedgerFacade.rethrowAsPivotalException(error);

            throw error;
        }
    }

    private static validateCurrencies(currencies: FspiopCurrency[]): void {
        if (currencies.length === 0) {
            throw new CentralLedgerException('At least one currency is required.');
        }
    }

    private static toCreateParticipantRequest(name: string, currency: FspiopCurrency): PostParticipantsRequest {
        const request = new PostParticipantsRequest();
        request.name = name;
        request.currency = currency;
        request.isProxy = false;

        return request;
    }

    private static toActiveRequest(): ParticipantIsActive {
        const request = new ParticipantIsActive();
        request.isActive = true;

        return request;
    }

    private static toInitialPositionAndLimitsRequest(currency: FspiopCurrency): PostInitialPositionAndLimitsRequest {
        const request = new PostInitialPositionAndLimitsRequest();
        request.currency = currency;
        request.limit = {
            type: CentralLedgerFacade.NET_DEBIT_CAP_LIMIT_TYPE,
            value: 0,
        };
        request.initialPosition = 0;

        return request;
    }

    private static toCreateHubAccountRequest(
        currency: FspiopCurrency,
        ledgerAccountType: string,
    ): PostParticipantsNameAccountsRequest {
        const request = new PostParticipantsNameAccountsRequest();
        request.currency = currency;
        request.type = ledgerAccountType;

        return request;
    }

    private static toDeferredNetSettlementModelRequest(currency: FspiopCurrency): SettlementModel {
        const request = new SettlementModel();
        request.name = `${CentralLedgerFacade.DEFERRED_NET_SETTLEMENT_MODEL_PREFIX}${currency}`;
        request.settlementGranularity = SettlementModelGranularity.NET;
        request.settlementInterchange = SettlementModelInterchange.MULTILATERAL;
        request.settlementDelay = SettlementModelDelay.DEFERRED;
        request.requireLiquidityCheck = true;
        request.ledgerAccountType = SettlementModelLedgerAccountType.POSITION;
        request.autoPositionReset = true;
        request.currency = currency;
        request.settlementAccountType = CentralLedgerFacade.SETTLEMENT_ACCOUNT_TYPE;

        return request;
    }

    private async createHubAccount(
        hubParticipantName: string,
        currency: FspiopCurrency,
        ledgerAccountType: string,
        write: CentralLedgerWrite = directWrite,
    ): Promise<void> {
        try {
            await write(() => this.centralLedgerAxios.createParticipantAccounts(
                hubParticipantName,
                CentralLedgerFacade.toCreateHubAccountRequest(currency, ledgerAccountType),
            ));
        } catch (error) {
            this.logger.error('createHubAccount failed.');
            CentralLedgerFacade.rethrowAsPivotalException(error);

            throw error;
        }
    }

    private async resolveHubParticipantName(): Promise<string> {
        const participants = await this.centralLedgerAxios.getParticipants();
        const hubParticipant = participants.find((participant) => {
            if (participant.name.toLowerCase() === CentralLedgerFacade.HUB_NAME.toLowerCase()) {
                return true;
            }

            return participant.accounts?.some((account) => {
                return account.ledgerAccountType === CentralLedgerFacade.HUB_MULTILATERAL_SETTLEMENT_ACCOUNT_TYPE
                    || account.ledgerAccountType === CentralLedgerFacade.HUB_RECONCILIATION_ACCOUNT_TYPE;
            }) ?? false;
        });

        if (hubParticipant == null) {
            throw new CentralLedgerException('Hub participant was not found in Central Ledger.');
        }

        return hubParticipant.name;
    }

    private async resolvePositionAccount(
        name: string,
        currency: FspiopCurrency,
        participant: CentralLedgerParticipant,
    ): Promise<CentralLedgerAccount> {
        const createdAccount = CentralLedgerFacade.findPositionAccount(participant, currency);

        if (createdAccount != null) {
            return createdAccount;
        }

        const currentParticipant = await this.centralLedgerAxios.getParticipant(name);
        const currentAccount = CentralLedgerFacade.findPositionAccount(currentParticipant, currency);

        if (currentAccount != null) {
            return currentAccount;
        }

        throw new CentralLedgerException(
            `Unable to resolve ${CentralLedgerFacade.POSITION_ACCOUNT_TYPE} account for ${name} (${currency}).`,
        );
    }

    private static findPositionAccount(
        participant: CentralLedgerParticipant,
        currency: FspiopCurrency,
    ): CentralLedgerAccount | undefined {
        return participant.accounts?.find((account) => {
            return account.ledgerAccountType === CentralLedgerFacade.POSITION_ACCOUNT_TYPE
                && account.currency === currency;
        });
    }

    async registerEndpoints(name: string, endpoint: string, write: CentralLedgerWrite = directWrite): Promise<void> {
        await this.registerParticipantEndpoints(name, endpoint, write);
    }

    async registerParticipantEndpoints(name: string, endpoint: string, write: CentralLedgerWrite = directWrite): Promise<void> {
        try {
            for (const definition of PARTICIPANT_ENDPOINT_TYPES) {
                const request = new PostParticipantsNameEndpointsRequest();
                request.type = definition.type;
                request.value = participantEndpointValue(endpoint, definition.path);

                await write(() => this.centralLedgerAxios.upsertParticipantEndpoints(name, request));
            }
        } catch (error) {
            this.logger.error('registerParticipantEndpoints failed.');
            CentralLedgerFacade.rethrowAsPivotalException(error);

            throw error;
        }
    }

}
