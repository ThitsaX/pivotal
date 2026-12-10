// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {TransferState} from '@shared/fspiop';
import {Column, Entity, Index, PrimaryGeneratedColumn} from 'typeorm';
import {RequestToPayAttemptState} from './request-to-pay-attempt-state';

@Entity({name: 'request_to_pay_attempt'})
@Index('request_to_pay_attempt_01_idx', ['requestToPayId'])
@Index('request_to_pay_attempt_02_idx', ['transferId'])
@Index('request_to_pay_attempt_03_idx', ['quoteId'])
export class RequestToPayAttempt {

    @PrimaryGeneratedColumn({type: 'bigint', name: 'id'})
    public id!: string;

    @Column({type: 'bigint', name: 'request_to_pay_id'})
    public requestToPayId!: string;

    @Column({type: 'varchar', length: 128, name: 'home_transaction_id', nullable: true})
    public homeTransactionId!: string | null;

    @Column({type: 'varchar', length: 36, name: 'quote_id', nullable: true})
    public quoteId!: string | null;

    @Column({type: 'varchar', length: 36, name: 'transfer_id', nullable: true})
    public transferId!: string | null;

    @Column({type: 'varchar', length: 64, name: 'state'})
    public state!: RequestToPayAttemptState;

    @Column({type: 'varchar', length: 32, name: 'transfer_state', nullable: true})
    public transferState!: TransferState | null;

    @Column({type: 'varchar', length: 32, name: 'error_code', nullable: true})
    public errorCode!: string | null;

    @Column({type: 'text', name: 'error_message', nullable: true})
    public errorMessage!: string | null;

    @Column({type: 'json', name: 'quote_json', nullable: true})
    public quoteJson!: Record<string, unknown> | null;

    @Column({type: 'boolean', name: 'backend_notified', default: false})
    public backendNotified!: boolean;

    @Column({type: 'int', name: 'check_count', default: 0})
    public checkCount!: number;

    @Column({type: 'datetime', name: 'last_checked_at', nullable: true})
    public lastCheckedAt!: Date | null;

    @Column({type: 'datetime', name: 'created_at'})
    public createdAt!: Date;

    @Column({type: 'datetime', name: 'updated_at'})
    public updatedAt!: Date;
}
