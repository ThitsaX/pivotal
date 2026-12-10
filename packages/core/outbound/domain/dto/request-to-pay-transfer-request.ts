// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {IsNotEmpty, IsString, MaxLength} from 'class-validator';

export class RequestToPayTransferRequest {
    @IsNotEmpty()
    @IsString()
    @MaxLength(36, {message: 'transactionRequestId must not exceed 36 characters'})
    transactionRequestId!: string;

    @IsNotEmpty()
    @IsString()
    @MaxLength(128, {message: 'homeTransactionId must not exceed 128 characters'})
    homeTransactionId!: string;
}
