// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter} from '@core/audit/activity';
import {CentralLedgerFacade} from '@shared/central-ledger';
import {PivotalException} from '@shared/foundation';
import {DbTarget} from '@shared/typeorm';
import {ParticipantRepository} from '../repository';
import {confirmedCallbackEndpoints, readCallbackEndpoints, trackLedgerWrites} from './participant-audit';
import {UpsertEndpointCommand} from './upsert-endpoint.command';

@CommandHandler(UpsertEndpointCommand)
export class UpsertEndpointHandler
    implements ICommandHandler<UpsertEndpointCommand, UpsertEndpointCommand.Output> {

    constructor(
        @Inject(CentralLedgerFacade)
        private readonly ledger: CentralLedgerFacade,
        @Inject(ParticipantRepository)
        private readonly repository: ParticipantRepository,
        private readonly auditWriter: ActivityAuditWriter,
    ) {
    }

    async execute(command: UpsertEndpointCommand): Promise<UpsertEndpointCommand.Output> {
        const {name, endpoint} = command.input;
        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.EndpointUpdate);
        const participant = await this.repository.findByName(name, DbTarget.Write);

        if (participant == null) {
            throw new PivotalException('PARTICIPANT_NOT_FOUND', `Participant not found for name: ${name}`);
        }

        audit.target(participant.id, participant.name);
        const before = await readCallbackEndpoints(this.ledger, name);
        await this.ledger.registerParticipantEndpoints(name, endpoint, trackLedgerWrites(audit));
        const after = await readCallbackEndpoints(this.ledger, name);
        const confirmed = confirmedCallbackEndpoints(after, endpoint);

        await this.auditWriter.record(audit, {
            outcome: 'SUCCESS',
            changes: before != null && confirmed
                ? {before: {callbackEndpoints: before}, after: {callbackEndpoints: after}}
                : undefined,
        });

        return new UpsertEndpointCommand.Output(participant.id);
    }
}
