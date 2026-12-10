// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {Transform, Type} from 'class-transformer';
import {
    IsDefined,
    IsEnum,
    IsISO8601,
    IsNotEmpty,
    IsOptional,
    IsString,
    MaxLength,
    Validate,
    ValidateNested,
    ValidatorConstraint,
    ValidatorConstraintInterface,
} from 'class-validator';
import {Currency, Extension, FspiopMoney, IsFspiopAmount, PartyIdType} from '@shared/fspiop';

@ValidatorConstraint({name: 'hasRtpPayerFspId', async: false})
class HasRtpPayerFspIdConstraint implements ValidatorConstraintInterface {
    validate(value: unknown): boolean {
        const fspId = (value as RequestToPayParty | undefined)?.fspId;
        return typeof fspId === 'string' && fspId.trim().length > 0;
    }

    defaultMessage(): string {
        return 'payer.fspId is required';
    }
}

export class RequestToPayParty {
    @IsDefined()
    @IsEnum(PartyIdType)
    idType!: PartyIdType;

    @IsNotEmpty()
    @IsString()
    @MaxLength(128, {message: 'idValue must not exceed 128 characters'})
    idValue!: string;

    @IsOptional()
    @IsString()
    @MaxLength(128, {message: 'idSubValue must not exceed 128 characters'})
    idSubValue?: string;

    @IsOptional()
    @IsString()
    @MaxLength(32, {message: 'fspId must not exceed 32 characters'})
    fspId?: string;

    @IsOptional()
    @IsString()
    @MaxLength(128, {message: 'displayName must not exceed 128 characters'})
    displayName?: string;
}

export class RequestToPayRequest {
    @IsNotEmpty()
    @IsString()
    @MaxLength(128, {message: 'homeR2PTxId must not exceed 128 characters'})
    homeR2PTxId!: string;

    @IsDefined()
    @ValidateNested()
    @Validate(HasRtpPayerFspIdConstraint)
    @Type(() => RequestToPayParty)
    payer!: RequestToPayParty;

    @IsDefined()
    @ValidateNested()
    @Type(() => RequestToPayParty)
    payee!: RequestToPayParty;

    @Transform(({value}) =>
        typeof value === 'string' || typeof value === 'number' ? FspiopMoney.normalizeAmount(value) : value)
    @IsFspiopAmount()
    amount!: string;

    @IsDefined()
    @IsEnum(Currency)
    currency!: Currency;

    @IsNotEmpty()
    @IsISO8601()
    expiration!: string;

    @Transform(({value}) => typeof value === 'string' && value.trim().length === 0 ? undefined : value)
    @IsOptional()
    @IsString()
    @MaxLength(128, {message: 'note must not exceed 128 characters'})
    note?: string;

    @IsOptional()
    extensionList?: Array<Extension>;
}
