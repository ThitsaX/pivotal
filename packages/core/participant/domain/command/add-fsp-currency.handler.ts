// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {CentralLedgerFacade} from '@shared/central-ledger';
import {PivotalException} from '@shared/foundation/exception/pivotal-exception';
import {DbTarget} from '@shared/typeorm';
import {ParticipantRepository} from '../repository';
import {AddFspCurrencyCommand} from './add-fsp-currency.command';
import {readCurrencies, trackLedgerWrites} from './participant-audit';

@CommandHandler(AddFspCurrencyCommand)
export class AddFspCurrencyHandler
    implements ICommandHandler<AddFspCurrencyCommand, AddFspCurrencyCommand.Output> {

    private static toParticipantNotFoundError(name: string): PivotalException {
        return new PivotalException('PARTICIPANT_NOT_FOUND', `Participant not found for name: ${name}`);
    }

    constructor(
        @Inject(CentralLedgerFacade)
        private readonly centralLedgerFacade: CentralLedgerFacade,
        @Inject(ParticipantRepository)
        private readonly repository: ParticipantRepository,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: AddFspCurrencyCommand): Promise<AddFspCurrencyCommand.Output> {
        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.FspCurrencyAdd);
        const participant = await this.repository.findByName(command.input.name, DbTarget.Write);

        if (participant == null) {
            throw AddFspCurrencyHandler.toParticipantNotFoundError(command.input.name);
        }

        audit.target(participant.id, participant.name);
        const {name, currency} = command.input;
        const before = await readCurrencies(this.centralLedgerFacade, name, [currency]);
        await this.centralLedgerFacade.addFspCurrency(name, currency, trackLedgerWrites(audit));
        const after = await readCurrencies(this.centralLedgerFacade, name, [currency]);
        await this.auditWriter.record(audit, {
            outcome: 'SUCCESS',
            changes: before != null && after?.includes(currency)
                ? {before: {currencies: before}, after: {currencies: after}}
                : undefined,
        });

        return new AddFspCurrencyCommand.Output(participant.id);
    }
}
