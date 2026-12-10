// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Currency, PartyIdType, TransactionRequestState} from '@shared/fspiop';
import {Column, Entity, Index, PrimaryGeneratedColumn} from 'typeorm';
import {RequestToPayRole} from './request-to-pay-role';
import {RequestToPayStatus} from './request-to-pay-status';

/**
 * Keeps Mojaloop amount strings as strings (no Number conversion).
 */
const DECIMAL_STRING_TRANSFORMER = {
    to(value: string | null): string | null {
        return value;
    },
    from(value: string | null): string | null {
        return value == null ? null : value;
    },
};

@Entity({name: 'request_to_pay'})
@Index('request_to_pay_01_uk', ['fspId', 'openHomeId'], {unique: true})
@Index('request_to_pay_02_uk', ['transactionRequestId', 'role'], {unique: true})
@Index('request_to_pay_03_idx', ['fspId', 'homeId'])
@Index('request_to_pay_04_idx', ['fspId', 'status'])
@Index('request_to_pay_05_idx', ['expiration', 'status'])
export class RequestToPay {

    @PrimaryGeneratedColumn({type: 'bigint', name: 'id'})
    public id!: string;

    @Column({type: 'varchar', length: 16, name: 'role'})
    public role!: RequestToPayRole;

    @Column({type: 'varchar', length: 32, name: 'fsp_id'})
    public fspId!: string;

    @Column({type: 'varchar', length: 128, name: 'home_id', nullable: true})
    public homeId!: string | null;

    @Column({type: 'varchar', length: 36, name: 'transaction_request_id'})
    public transactionRequestId!: string;

    @Column({type: 'varchar', length: 32, name: 'payer_fsp_id'})
    public payerFspId!: string;

    @Column({type: 'varchar', length: 32, name: 'payer_id_type'})
    public payerIdType!: PartyIdType;

    @Column({type: 'varchar', length: 128, name: 'payer_id_value'})
    public payerIdValue!: string;

    @Column({type: 'varchar', length: 128, name: 'payer_id_sub_value', nullable: true})
    public payerIdSubValue!: string | null;

    @Column({type: 'varchar', length: 32, name: 'payee_fsp_id'})
    public payeeFspId!: string;

    @Column({type: 'varchar', length: 32, name: 'payee_id_type'})
    public payeeIdType!: PartyIdType;

    @Column({type: 'varchar', length: 128, name: 'payee_id_value'})
    public payeeIdValue!: string;

    @Column({type: 'varchar', length: 128, name: 'payee_display_name', nullable: true})
    public payeeDisplayName!: string | null;

    @Column({
        type: 'decimal',
        precision: 34,
        scale: 4,
        name: 'amount',
        transformer: DECIMAL_STRING_TRANSFORMER,
    })
    public amount!: string;

    @Column({type: 'varchar', length: 3, name: 'currency'})
    public currency!: Currency;

    @Column({type: 'varchar', length: 128, name: 'note', nullable: true})
    public note!: string | null;

    @Column({type: 'datetime', name: 'expiration'})
    public expiration!: Date;

    @Column({type: 'varchar', length: 32, name: 'transaction_request_state', nullable: true})
    public transactionRequestState!: TransactionRequestState | null;

    @Column({type: 'varchar', length: 32, name: 'status'})
    public status!: RequestToPayStatus;

    @Column({type: 'varchar', length: 64, name: 'reason', nullable: true})
    public reason!: string | null;

    @Column({type: 'varchar', length: 32, name: 'error_code', nullable: true})
    public errorCode!: string | null;

    @Column({type: 'text', name: 'error_message', nullable: true})
    public errorMessage!: string | null;

    @Column({type: 'varchar', length: 64, name: 'request_hash', nullable: true})
    public requestHash!: string | null;

    @Column({type: 'varchar', length: 128, name: 'open_home_id', nullable: true})
    public openHomeId!: string | null;

    @Column({type: 'varchar', length: 36, name: 'completed_transfer_id', nullable: true})
    public completedTransferId!: string | null;

    @Column({type: 'datetime', name: 'completed_at', nullable: true})
    public completedAt!: Date | null;

    @Column({type: 'datetime', name: 'created_at'})
    public createdAt!: Date;

    @Column({type: 'datetime', name: 'updated_at'})
    public updatedAt!: Date;
}
