// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Column, Entity, PrimaryGeneratedColumn} from 'typeorm';
import {ActivityAction, ActivityOutcome} from './activity-audit.actions';
import {ActivityChanges} from './activity-audit-changes';

@Entity({name: 'activity_audit_events'})
export class ActivityAuditEvent {
    @PrimaryGeneratedColumn({type: 'bigint'})
    id!: string;

    @Column({name: 'created_at', type: 'datetime', precision: 6})
    createdAt!: Date;

    @Column({name: 'actor_user_id', type: 'bigint', nullable: true})
    actorUserId!: string | null;

    @Column({name: 'fsp_id', type: 'varchar', length: 128, nullable: true})
    fspId!: string | null;

    @Column({name: 'action_code', type: 'varchar', length: 100})
    actionCode!: ActivityAction;

    @Column({name: 'resource_type', type: 'varchar', length: 64})
    resourceType!: string;

    @Column({name: 'resource_id', type: 'varchar', length: 128, nullable: true})
    resourceId!: string | null;

    @Column({name: 'target_fsp_id', type: 'varchar', length: 128, nullable: true})
    targetFspId!: string | null;

    @Column({type: 'varchar', length: 16})
    outcome!: ActivityOutcome;

    @Column({type: 'varchar', length: 512, nullable: true})
    reason!: string | null;

    @Column({name: 'error_code', type: 'varchar', length: 128, nullable: true})
    errorCode!: string | null;

    @Column({name: 'transfer_id', type: 'varchar', length: 128, nullable: true})
    transferId!: string | null;

    @Column({name: 'value_changed', type: 'json', nullable: true})
    valueChanged!: ActivityChanges | null;
}
