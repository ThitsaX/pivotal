// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Transform} from 'class-transformer';
import {IsBoolean, IsDefined} from 'class-validator';

export class PutRequestToPayTransferRequest {
    @IsDefined()
    @Transform(({value}) => value === true || value === 'true')
    @IsBoolean()
    acceptQuote!: boolean;
}
