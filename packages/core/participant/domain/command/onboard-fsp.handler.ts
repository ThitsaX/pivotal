// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Inject, Logger, Optional} from '@nestjs/common';
import {CommandHandler, ICommandHandler} from '@nestjs/cqrs';
import {ActivityAction, ActivityAuditContext, ActivityAuditWriter, ACTIVITY_AUDIT_HUB} from '@core/audit/activity';
import {PivotalException} from '@shared/foundation';
import {CentralLedgerFacade} from '@shared/central-ledger';
import {FspiopVerifyMode} from '@shared/fspiop';
import {DbTarget} from '@shared/typeorm';
import {SigningTenantPublisher} from '../component';
import {JwsKeyProvisioner} from '../component/store';
import {Participant, ParticipantKey, ParticipantKeyRole} from '../model';
import {ParticipantKeyRepository, ParticipantRepository} from '../repository';
import {OnboardFspCommand} from './onboard-fsp.command';
import {confirmedCallbackEndpoints, readCallbackEndpoints, readCurrencies, trackLedgerWrites} from './participant-audit';

/**
 * Onboards a participant and provisions the signing key it will use towards the Hub, where this
 * deployment holds one.
 *
 * No private key crosses the API. Under the Vault profile the key is created here and goes straight
 * to Vault. Under the HSM profile a custodian has already created it inside the hardware, and this
 * only records its public half. Only the legacy database profile hands a private key back to be
 * stored. That is why the request carries no key fields at all — an operator has nothing to paste,
 * and nothing to lose.
 *
 * Signing is left **off**. A tenant that signs before its public key has reached MCM produces
 * signatures no peer can verify, which surfaces as a Hub rejection rather than as a provisioning
 * problem. trust-manager publishes the key and turns signing on once MCM confirms it.
 */
@CommandHandler(OnboardFspCommand)
export class OnboardFspHandler
    implements ICommandHandler<OnboardFspCommand, OnboardFspCommand.Output> {

    private readonly logger = new Logger(OnboardFspHandler.name);

    constructor(
        @Inject(CentralLedgerFacade)
        private readonly centralLedgerFacade: CentralLedgerFacade,
        @Inject(ParticipantRepository)
        private readonly repository: ParticipantRepository,
        @Inject(ParticipantKeyRepository)
        private readonly participantKeyRepository: ParticipantKeyRepository,
        @Inject(JwsKeyProvisioner)
        private readonly keyProvisioner: JwsKeyProvisioner,
        private readonly auditWriter: ActivityAuditWriter,
        // Optional so a deployment without NATS still onboards. Announcing is an optimisation:
        // without it trust-manager's periodic reconcile publishes the key instead, a little later.
        // Refusing to onboard because a message bus is absent would be a worse trade.
        @Optional() @Inject(SigningTenantPublisher)
        private readonly signingTenantPublisher?: SigningTenantPublisher,
    ) {
    }

    async execute(command: OnboardFspCommand): Promise<OnboardFspCommand.Output> {
        const {name, currencies, endpoint, accessPublicKey} = command.input;
        const audit = command.input.audit ?? new ActivityAuditContext(ActivityAction.Onboard);
        if (name.trim() === ACTIVITY_AUDIT_HUB) {
            throw new PivotalException('PARTICIPANT_NAME_INVALID', 'HUB is reserved for the Hub organisation.');
        }

        const existingKey = await this.participantKeyRepository.findByFspId(name, DbTarget.Write);
        const holdsKey = existingKey?.jwsPublicKey != null && existingKey.jwsPublicKey.trim().length > 0;

        // Before the ledger, so a tenant that cannot be given a key is refused rather than left
        // registered at the Hub with no key to sign with. Should the key step still fail after the
        // ledger, onboarding again completes it: a tenant without a key is checked and provisioned
        // afresh.
        if (!holdsKey) {
            await this.keyProvisioner.assertReady(name);
        }

        const [oldCurrencies, oldEndpoints] = await Promise.all([
            readCurrencies(this.centralLedgerFacade, name, currencies),
            readCallbackEndpoints(this.centralLedgerFacade, name),
        ]);
        const knownParticipant = await this.repository.findByName(name, DbTarget.Write);
        if (knownParticipant != null) {
            audit.target(knownParticipant.id, knownParticipant.name);
        }
        await this.centralLedgerFacade.onboardFsp(name, currencies, endpoint, trackLedgerWrites(audit));
        audit.remoteEffectPossible = true;

        const {existing, saved} = await this.repository.transaction(async (manager) => {
            const existing = await this.repository.findByName(name, DbTarget.Write, manager, 'pessimistic_write');
            const entity = new Participant(name, null, null, accessPublicKey, existing?.id);
            const saved = await this.repository.save(entity, manager);
            return {existing, saved};
        });
        audit.target(saved.id, saved.name);

        const redactedFields = await this.provisionSigningKey(name);
        if ((existing?.accessPublicKey ?? null) !== saved.accessPublicKey) {
            redactedFields.push('accessPublicKey');
        }

        const [newCurrencies, newEndpoints] = await Promise.all([
            readCurrencies(this.centralLedgerFacade, name, currencies),
            readCallbackEndpoints(this.centralLedgerFacade, name),
        ]);
        const before: Record<string, unknown> = {name: existing?.name ?? null};
        const after: Record<string, unknown> = {name: saved.name};
        if (oldCurrencies != null && newCurrencies != null && currencies.every((currency) => newCurrencies.includes(currency))) {
            before.currencies = oldCurrencies;
            after.currencies = newCurrencies;
        }
        if (oldEndpoints != null && confirmedCallbackEndpoints(newEndpoints, endpoint)) {
            before.callbackEndpoints = oldEndpoints;
            after.callbackEndpoints = newEndpoints;
        }
        await this.auditWriter.record(audit, {
            outcome: 'SUCCESS', changes: {before, after, redactedFields},
        });

        return new OnboardFspCommand.Output(saved.id);
    }

    /**
     * Gives the tenant a signing key and the row that makes it one.
     *
     * Skipped when a key is already held: onboarding is re-runnable — an operator correcting an
     * endpoint should not silently replace a key that peers have already pulled, which would break
     * verification for every one of them until they pull again.
     */
    private async provisionSigningKey(fspId: string): Promise<string[]> {

        const existing = await this.participantKeyRepository.findByFspId(fspId, DbTarget.Write);

        if (existing?.jwsPublicKey != null && existing.jwsPublicKey.trim().length > 0) {
            this.logger.log(
                `'${fspId}' already holds a signing key; leaving it in place. Rotate deliberately `
                + 'rather than by re-onboarding.',
            );
            return [];
        }

        const provisioned = await this.keyProvisioner.provision(fspId);

        if (provisioned == null) {
            this.logger.log(
                `'${fspId}' onboarded without a Hub-facing signing key: this deployment holds none.`);
            return [];
        }

        const participantKey = existing ?? new ParticipantKey();

        participantKey.fspId = fspId;
        participantKey.role = ParticipantKeyRole.Self;
        participantKey.jwsPublicKey = provisioned.publicKeyPem;

        // Undefined under both modern profiles: the key is in Vault, or inside the HSM. Only the
        // legacy database profile has a private key to store here.
        participantKey.jwsPrivateKey = provisioned.legacyPrivateKeyPem ?? null;

        // Left off until trust-manager has published the public key to MCM and confirmed it. The
        // activation record is cleared with it: this is a key nothing has ever signed with, so any
        // earlier activation of this tenant says nothing about whether this one should be trusted
        // on — and leaving it set would stop the sweep from ever switching signing back on.
        participantKey.jwsSignEnabled = false;
        participantKey.jwsSignActivatedAt = null;
        participantKey.jwsVerifyMode = existing?.jwsVerifyMode ?? FspiopVerifyMode.Off;

        await this.participantKeyRepository.save(participantKey);

        this.logger.log(
            `Provisioned '${fspId}' as a signing tenant. Signing stays off until its public key is `
            + 'published to MCM.',
        );

        await this.signingTenantPublisher?.publish(fspId);
        return provisioned.legacyPrivateKeyPem == null ? ['jwsPublicKey'] : ['jwsPublicKey', 'jwsPrivateKey'];
    }
}
