import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {plainToInstance} from 'class-transformer';
import {validate, ValidationError} from 'class-validator';
import {
    PutSendMoneyRequest,
    SendMoneyController,
} from '../../../../packages/apps/web-outbound/controllers/send-money.controller';
import {PostSendMoneyCommand, PutAcceptPartyCommand, PutAcceptQuoteCommand, SendMoneyRequest} from '../../../../packages/core/outbound/domain';
import {FspiopErrors, FspiopException} from '../../../../packages/shared/fspiop';
import {MdcContext} from '../../../../packages/shared/foundation';
import { Test, TestingModule } from '@nestjs/testing';
import { AmountTypeConstraint } from '../../../../packages/shared/fspiop';
import { useContainer } from 'class-validator';
import { HasPayeeFspIdConstraint } from '../../../../packages/core/outbound/domain/component/has-payee-fsp-id.constraint';
import { ToIdTypeSubScenarioConstraint } from '../../../../packages/core/outbound/domain/component/to-id-type-subscenario.constraint';
import { AcceptQuoteTestDelay } from '../../../../packages/apps/web-outbound/component/accept-quote-test-delay';


async function validateRequest(body: Record<string, unknown>): Promise<{
    request: PutSendMoneyRequest;
    errors:  ValidationError[];
}> {
    const request = plainToInstance(PutSendMoneyRequest, body);
    const errors = await validate(request, {whitelist: true});

    return {request, errors};
}


async function validateSendMoneyRequest(
    body: Record<string, unknown>,
    strictAmountType: boolean = false,
    payeeFspIdRequired: boolean = true,
    validateToIdTypeBySubScenario: boolean = false,
): Promise<{
    request: SendMoneyRequest;
    errors:  ValidationError[];
}> {
    const moduleRef: TestingModule = await Test.createTestingModule({
        providers: [
            {
                provide: AmountTypeConstraint,
                useValue: new AmountTypeConstraint(strictAmountType),
            },
            {
                provide: HasPayeeFspIdConstraint,
                useValue: new HasPayeeFspIdConstraint(payeeFspIdRequired),
            },
            {
                provide: ToIdTypeSubScenarioConstraint,
                useValue: new ToIdTypeSubScenarioConstraint(validateToIdTypeBySubScenario),
            },
        ],
    }).compile();
    useContainer(moduleRef, { fallbackOnErrors: true });

    const request = plainToInstance(SendMoneyRequest, body);
    const errors = await validate(request, {whitelist: true});

    return {request, errors};
}

function messages(errors: ValidationError[]): string[] {
    return errors.flatMap((error) => [
        ...Object.values(error.constraints ?? {}),
        ...messages(error.children ?? []),
    ]);
}

function sendMoneyBody(fromFspId: string, toFspId: string): Record<string, unknown> {
    return {
        homeTransactionId: 'home-1',
        from: {
            idType: 'MSISDN',
            idValue: '2769100001',
            fspId: fromFspId,
        },
        to: {
            idType: 'MSISDN',
            idValue: '2769200001',
            fspId: toFspId,
        },
        amountType: 'SEND',
        amount: 12,
        currency: 'USD',
        transactionType: 'TRANSFER',
        subScenario: 'PERSON_TO_PERSON',
    };
}

describe('PutSendMoneyRequest', () => {

    it('requires amount when acceptParty is true', async () => {
        const {errors} = await validateRequest({acceptParty: true});

        assert.ok(messages(errors).includes('amount is required'));
    });

    it('rejects blank amount when acceptParty is true', async () => {
        const {request, errors} = await validateRequest({acceptParty: true, amount: '   '});

        assert.equal(request.amount, '');
        assert.ok(messages(errors).includes('amount is required'));
    });

    it('rejects malformed amount when acceptParty is true', async () => {
        const {errors} = await validateRequest({acceptParty: true, amount: 'abc'});

        assert.ok(messages(errors).includes('amount must be a valid FSPIOP Amount'));
    });

    it('normalizes a valid acceptParty amount', async () => {
        const {request, errors} = await validateRequest({acceptParty: true, amount: '  12.34  '});

        assert.deepEqual(errors, []);
        assert.equal(request.amount, '12.34');
    });

    it('normalizes a valid numeric acceptParty amount', async () => {
        const {request, errors} = await validateRequest({acceptParty: true, amount: 12});

        assert.deepEqual(errors, []);
        assert.equal(request.amount, '12');
    });

    it('keeps direct extensionList array when acceptParty is true', async () => {
        const extensionList = [
            {key: 'payerProvidedSchemeFee', value: '10'},
            {key: 'payerProvidedPayerFee', value: '5'},
        ];
        const {request, errors} = await validateRequest({acceptParty: true, amount: '12.34', extensionList});

        assert.deepEqual(errors, []);
        assert.deepEqual(request.extensionList, extensionList);
    });

    it('keeps legacy wrapped extensionList when acceptParty is true', async () => {
        const extensionList = {
            extension: [
                {key: 'payerProvidedSchemeFee', value: '10'},
                {key: 'payerProvidedPayerFee', value: '5'},
            ],
        };
        const {request, errors} = await validateRequest({acceptParty: true, amount: '12.34', extensionList});

        assert.deepEqual(errors, []);
        assert.deepEqual(request.extensionList, extensionList);
    });

    it('strips trailing fractional zeros so 44.40 is accepted as 44.4', async () => {
        const {request, errors} = await validateRequest({acceptParty: true, amount: '44.40'});

        assert.deepEqual(errors, []);
        assert.equal(request.amount, '44.4');
    });

    it('does not require amount when acceptParty is false (rejection)', async () => {
        const {errors} = await validateRequest({acceptParty: false});

        assert.deepEqual(errors, []);
    });

    it('does not require amount when only acceptQuote is provided', async () => {
        const {errors} = await validateRequest({acceptQuote: true});

        assert.deepEqual(errors, []);
    });

    it('accepts and trims homeTransactionId with acceptQuote', async () => {
        const {request, errors} = await validateRequest({
            acceptQuote: true,
            homeTransactionId: '  payer-home-final  ',
        });

        assert.deepEqual(errors, []);
        assert.equal(request.homeTransactionId, 'payer-home-final');
    });

    it('rejects a blank homeTransactionId with acceptQuote', async () => {
        const {errors} = await validateRequest({acceptQuote: true, homeTransactionId: '   '});

        assert.ok(messages(errors).includes('homeTransactionId should not be empty'));
    });

    it('rejects an over-length homeTransactionId with acceptQuote', async () => {
        const {errors} = await validateRequest({acceptQuote: true, homeTransactionId: 'h'.repeat(129)});

        assert.ok(messages(errors).includes('homeTransactionId must not exceed 128 characters'));
    });
});

describe('SendMoneyRequest', () => {

    it('normalizes a valid numeric amount', async () => {
        const {request, errors} = await validateSendMoneyRequest(sendMoneyBody('wallet1', 'wallet2'));

        assert.deepEqual(errors, []);
        assert.equal(request.amount, '12');
    });

    it('accepts an empty note and normalizes it to undefined', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.note = '';

        const {request, errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
        assert.equal(request.note, undefined);
    });

    it('accepts 32-character payer and payee FSP IDs', async () => {
        const fspId = 'f'.repeat(32);
        const {errors} = await validateSendMoneyRequest(sendMoneyBody(fspId, fspId));

        assert.deepEqual(errors, []);
    });

    it('accepts a missing payee FSP ID for oracle-based resolution', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        delete (body.to as Record<string, unknown>).fspId;
        Object.assign(body.to as Record<string, unknown>, {
            idType:  'ALIAS',
            idValue: 'merchant-123',
        });

        const {request, errors} = await validateSendMoneyRequest(body, false, false);

        assert.deepEqual(errors, []);
        assert.equal(request.to.fspId, undefined);
    });

    it('rejects a missing payee FSP ID when required by configuration', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        delete (body.to as Record<string, unknown>).fspId;
        Object.assign(body.to as Record<string, unknown>, {
            idType: 'ALIAS',
            idValue: 'merchant-123',
        });
    
        const {errors} = await validateSendMoneyRequest(body, false, true);
    
        assert.ok(messages(errors).includes('to.fspId is required'));
    });
    
    it('accepts a present payee FSP ID when required by configuration', async () => {
        const {errors} = await validateSendMoneyRequest(
            sendMoneyBody('wallet1', 'wallet2'),
            false,
            true,
        );
    
        assert.deepEqual(errors, []);
    });

    it('normalizes an empty payee FSP ID to undefined', async () => {
        const body = sendMoneyBody('wallet1', '');
        Object.assign(body.to as Record<string, unknown>, {
            idType:  'BUSINESS',
            idValue: 'merchant-123',
        });

        const {request, errors} = await validateSendMoneyRequest(body, false, false);

        assert.deepEqual(errors, []);
        assert.equal(request.to.fspId, undefined);
    });

    it('still requires the payer FSP ID', async () => {
        const body = sendMoneyBody('', 'wallet2');

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('from.fspId is required'));
    });

    it('accepts underscores and hyphens in FSP IDs', async () => {
        const {errors} = await validateSendMoneyRequest(sendMoneyBody('payer_fsp-1', 'payee_fsp-2'));

        assert.deepEqual(errors, []);
    });

    it('rejects unsupported characters in FSP IDs', async () => {
        const {errors} = await validateSendMoneyRequest(sendMoneyBody('payer.fsp', 'payee fsp'));

        assert.equal(
            messages(errors).filter((message) => message === 'fspId must contain only letters, numbers, underscores, or hyphens').length,
            2,
        );
    });

    it('rejects a 33-character payer FSP ID', async () => {
        const {errors} = await validateSendMoneyRequest(sendMoneyBody('f'.repeat(33), 'wallet2'));

        assert.ok(messages(errors).includes('fspId must not exceed 32 characters'));
    });

    it('rejects a 33-character payee FSP ID', async () => {
        const {errors} = await validateSendMoneyRequest(sendMoneyBody('wallet1', 'f'.repeat(33)));

        assert.ok(messages(errors).includes('fspId must not exceed 32 characters'));
    });

    it('accepts a 128-character payer idValue', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        Object.assign(body.from as Record<string, unknown>, {
            idType:  'ACCOUNT_ID',
            idValue: 'x'.repeat(128),
        });

        const {errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
    });

    it('accepts international and leading-zero local MSISDN values', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).idValue = '+224621234567';
        (body.to as Record<string, unknown>).idValue = '09980702315';

        const {errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
    });

    it('rejects malformed and formatted MSISDN values', async () => {
        const invalidValues = [
            '+224 621 234 567',
            '224-621-234-567',
            '+09980702315',
            '1234567890123456',
        ];

        for (const idValue of invalidValues) {
            const body = sendMoneyBody('wallet1', 'wallet2');
            (body.to as Record<string, unknown>).idValue = idValue;

            const {errors} = await validateSendMoneyRequest(body);

            assert.ok(
                messages(errors).includes('idValue for MSISDN must contain 2 to 15 digits, with an optional leading plus sign for international numbers'),
                `expected MSISDN validation error for ${idValue}`,
            );
        }
    });

    it('accepts visible Mojaloop party identifier formats', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        Object.assign(body.from as Record<string, unknown>, {
            idType:  'MSISDN',
            idValue: '+224621234567',
        });
        Object.assign(body.to as Record<string, unknown>, {
            idType:  'EMAIL',
            idValue: 'person+tag@example.com',
        });

        const {errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
    });

    it('accepts letters, numbers, underscores, and hyphens in BUSINESS and ALIAS idValue', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        Object.assign(body.from as Record<string, unknown>, {
            idType:  'BUSINESS',
            idValue: 'BUSINESS_123-ABC',
        });
        Object.assign(body.to as Record<string, unknown>, {
            idType:  'ALIAS',
            idValue: 'LBR-MER_00012345',
        });

        const {errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
    });

    it('rejects unsupported characters in BUSINESS and ALIAS idValue', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        Object.assign(body.from as Record<string, unknown>, {
            idType:  'BUSINESS',
            idValue: 'business.example',
        });
        Object.assign(body.to as Record<string, unknown>, {
            idType:  'ALIAS',
            idValue: 'merchant alias',
        });

        const {errors} = await validateSendMoneyRequest(body);

        assert.equal(
            messages(errors).filter((message) => message === 'idValue for BUSINESS or ALIAS must contain only letters, numbers, underscores, or hyphens').length,
            2,
        );
    });

    it('rejects control characters in payer and payee idValue', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).idValue = '\u0003 /bin/sleep 4 \r';
        (body.to as Record<string, unknown>).idValue = '2769\u200B200001';

        const {errors} = await validateSendMoneyRequest(body);

        assert.equal(
            messages(errors).filter((message) => message === 'idValue must not contain control or formatting characters').length,
            2,
        );
    });

    it('rejects a 129-character payer idValue (the payer_id overflow that jammed the audit consumer)', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        Object.assign(body.from as Record<string, unknown>, {
            idType:  'ACCOUNT_ID',
            idValue: 'x'.repeat(129),
        });

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('idValue must not exceed 128 characters'));
    });

    it('rejects a 129-character payee idValue', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        Object.assign(body.to as Record<string, unknown>, {
            idType:  'ACCOUNT_ID',
            idValue: 'x'.repeat(129),
        });

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('idValue must not exceed 128 characters'));
    });

    it('rejects an over-length idSubValue', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).idSubValue = 'x'.repeat(129);

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('idSubValue must not exceed 128 characters'));
    });

    it('accepts a 32-character subScenario', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'S'.repeat(32);

        const {errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
    });

    it('rejects a 33-character subScenario (FSPIOP TransactionSubScenario max 32)', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'S'.repeat(33);

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('subScenario must not exceed 32 characters'));
    });

    it('rejects an over-length note', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.note = 'x'.repeat(129);

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('note must not exceed 128 characters'));
    });

    it('rejects an over-length homeTransactionId', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.homeTransactionId = 'x'.repeat(129);

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('homeTransactionId must not exceed 128 characters'));
    });

    it('rejects an over-length party name field (lastName)', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).lastName = 'x'.repeat(129);

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('lastName must not exceed 128 characters'));
    });

    it('accepts a missing payer displayName', async () => {
        const {errors} = await validateSendMoneyRequest(sendMoneyBody('wallet1', 'wallet2'));

        assert.deepEqual(errors, []);
    });

    it('accepts a null payer displayName', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).displayName = null;

        const {errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
    });

    it('accepts an empty-string payer displayName', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).displayName = '';

        const {errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
    });

    it('trims and accepts a valid payer displayName', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).displayName = '  José García  ';

        const {request, errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
        assert.equal(request.from.displayName, 'José García');
    });

    it('accepts payer displayNames with letters, digits, and common punctuation', async () => {
        for (const displayName of [
            'John Doe',
            "O'Brien",
            'A&B Trading (Pvt) Ltd',
            'Shop #5',
            'Mary/Jane Store',
        ]) {
            const body = sendMoneyBody('wallet1', 'wallet2');
            (body.from as Record<string, unknown>).displayName = displayName;

            const {errors} = await validateSendMoneyRequest(body);

            assert.deepEqual(errors, [], displayName);
        }
    });

    it('rejects a whitespace-only payer displayName', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).displayName = '   ';

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).some((message) => message.startsWith('from.displayName must be')));
    });

    it('rejects a symbols-only payer displayName', async () => {
        for (const displayName of ['---', '...', '@#$!', '()', '&&']) {
            const body = sendMoneyBody('wallet1', 'wallet2');
            (body.from as Record<string, unknown>).displayName = displayName;

            const {errors} = await validateSendMoneyRequest(body);

            assert.ok(
                messages(errors).some((message) => message.startsWith('from.displayName must be')),
                displayName,
            );
        }
    });

    it('rejects a payer displayName with a newline or tab', async () => {
        for (const displayName of ['John\nDoe', 'John\tDoe']) {
            const body = sendMoneyBody('wallet1', 'wallet2');
            (body.from as Record<string, unknown>).displayName = displayName;

            const {errors} = await validateSendMoneyRequest(body);

            assert.ok(
                messages(errors).some((message) => message.startsWith('from.displayName must be')),
                displayName,
            );
        }
    });

    it('rejects a payer displayName with a zero-width space', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).displayName = 'John\u200BDoe';

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).some((message) => message.startsWith('from.displayName must be')));
    });

    it('rejects a payer displayName longer than 128 characters after trimming', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.from as Record<string, unknown>).displayName = `  ${'a'.repeat(129)}  `;

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).some((message) => message.startsWith('from.displayName must be')));
    });

    it('does not validate a whitespace-only payee displayName', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.to as Record<string, unknown>).displayName = '   ';

        const {errors} = await validateSendMoneyRequest(body);

        assert.deepEqual(errors, []);
    });

    it('rejects an over-length merchantClassificationCode', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        (body.to as Record<string, unknown>).merchantClassificationCode = '12345';

        const {errors} = await validateSendMoneyRequest(body);

        assert.ok(messages(errors).includes('merchantClassificationCode must not exceed 4 characters'));
    });

    for (const subScenario of ['GOVERNMENT_TO_PERSON', 'BUSINESS_TO_GOVERNMENT', 'SOME_NEW_SCENARIO']) {
        for (const amountType of ['SEND', 'RECEIVE']) {
            it(`accepts ${amountType} for ${subScenario} without an explicit amountType rule`, async () => {
                const body = sendMoneyBody('wallet1', 'wallet2');
                body.subScenario = subScenario;
                body.amountType = amountType;

                const {errors} = await validateSendMoneyRequest(body, true);

                assert.deepEqual(errors, []);
            });
        }
    }

    for (const [subScenario, amountType] of [
        ['PERSON_TO_PERSON', 'RECEIVE'],
        ['PERSON_TO_BUSINESS', 'SEND'],
    ]) {
        it(`preserves the explicit ${subScenario} rule allowing ${amountType}`, async () => {
            const body = sendMoneyBody('wallet1', 'wallet2');
            body.subScenario = subScenario;
            body.amountType = amountType;

            const {errors} = await validateSendMoneyRequest(body, true);

            assert.deepEqual(errors, []);
        });
    }

    it('still rejects invalid or missing amountType when no scenario-specific rule exists', async () => {
        for (const subScenario of ['GOVERNMENT_TO_PERSON', 'BUSINESS_TO_GOVERNMENT', 'SOME_NEW_SCENARIO']) {
            for (const amountType of ['INVALID', 'send', '', undefined]) {
                const body = sendMoneyBody('wallet1', 'wallet2');
                body.subScenario = subScenario;
                if (amountType === undefined) {
                    delete body.amountType;
                } else {
                    body.amountType = amountType;
                }

                const {errors} = await validateSendMoneyRequest(body, true);
                const constraints = errors.find(error => error.property === 'amountType')?.constraints;

                assert.ok(constraints?.isEnum, `${subScenario}: ${amountType}`);
                if (amountType === undefined) {
                    assert.ok(constraints?.isDefined);
                }
            }
        }
    });

    it('still requires a non-empty subScenario', async () => {
        for (const subScenario of ['', undefined]) {
            const body = sendMoneyBody('wallet1', 'wallet2');
            if (subScenario === undefined) {
                delete body.subScenario;
            } else {
                body.subScenario = subScenario;
            }

            const {errors} = await validateSendMoneyRequest(body, true);

            assert.ok(errors.find(error => error.property === 'subScenario')?.constraints?.isNotEmpty);
        }
    });

    it('rejects SEND amountType if subScenario is PERSON_TO_PERSON', async () => {
        process.env["STRICT_AMOUNT_TYPE"] = 'true';
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'PERSON_TO_PERSON';
        body.amountType = 'SEND'

        const {errors} = await validateSendMoneyRequest(body, true);

        assert.ok(messages(errors).includes('Invalid amountType value'));
    })

    it('rejects RECEIVE amountType if subScenario is PERSON_TO_BUSINESS', async () => {
        process.env["STRICT_AMOUNT_TYPE"] = 'true';
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'PERSON_TO_BUSINESS';
        body.amountType = 'RECEIVE'

        const {errors} = await validateSendMoneyRequest(body, true);

        assert.ok(messages(errors).includes('Invalid amountType value'));
    })

    it('does not validate amountType if STRICT_AMOUNT_TYPE is set to false', async () => {
        const STRICT_AMOUNT_TYPE = false;
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'PERSON_TO_BUSINESS';
        body.amountType = 'RECEIVE'

        const {errors} = await validateSendMoneyRequest(body, STRICT_AMOUNT_TYPE);

        assert.deepEqual(errors, []);
    })

    it('rejects BUSINESS to.idType when subScenario is PERSON_TO_PERSON and validation is enabled', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'PERSON_TO_PERSON';
        Object.assign(body.to as Record<string, unknown>, {
            idType: 'BUSINESS',
            idValue: 'MERCHANT001',
        });

        const {errors} = await validateSendMoneyRequest(body, false, true, true);

        assert.ok(messages(errors).includes('to.idType does not match the specified subScenario'));
    });

    it('accepts MSISDN and ACCOUNT_ID to.idType for PERSON_TO_PERSON when validation is enabled', async () => {
        for (const idType of ['MSISDN', 'ACCOUNT_ID']) {
            const body = sendMoneyBody('wallet1', 'wallet2');
            body.subScenario = 'PERSON_TO_PERSON';
            Object.assign(body.to as Record<string, unknown>, {
                idType,
                idValue: idType === 'MSISDN' ? '2769200001' : 'account-1',
            });

            const {errors} = await validateSendMoneyRequest(body, false, true, true);

            assert.deepEqual(errors, [], `expected ${idType} to be accepted for PERSON_TO_PERSON`);
        }
    });

    it('rejects MSISDN to.idType when subScenario is PERSON_TO_BUSINESS and validation is enabled', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'PERSON_TO_BUSINESS';
        body.amountType = 'SEND';
        Object.assign(body.to as Record<string, unknown>, {
            idType: 'MSISDN',
            idValue: '2769200001',
        });

        const {errors} = await validateSendMoneyRequest(body, false, true, true);

        assert.ok(messages(errors).includes('to.idType does not match the specified subScenario'));
    });

    it('accepts BUSINESS to.idType for PERSON_TO_BUSINESS when validation is enabled', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'PERSON_TO_BUSINESS';
        body.amountType = 'SEND';
        Object.assign(body.to as Record<string, unknown>, {
            idType: 'BUSINESS',
            idValue: 'MERCHANT001',
        });

        const {errors} = await validateSendMoneyRequest(body, false, true, true);

        assert.deepEqual(errors, []);
    });

    it('skips to.idType rules for subScenarios without an explicit allow-list', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'GOVERNMENT_TO_PERSON';
        Object.assign(body.to as Record<string, unknown>, {
            idType: 'BUSINESS',
            idValue: 'MERCHANT001',
        });

        const {errors} = await validateSendMoneyRequest(body, false, true, true);

        assert.deepEqual(errors, []);
    });

    it('does not validate to.idType when VALIDATE_TO_IDTYPE_BY_SUBSCENARIO is false', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'PERSON_TO_PERSON';
        Object.assign(body.to as Record<string, unknown>, {
            idType: 'BUSINESS',
            idValue: 'MERCHANT001',
        });

        const {errors} = await validateSendMoneyRequest(body, false, true, false);

        assert.deepEqual(errors, []);
    });

    it('does not apply to.idType rules to from.idType', async () => {
        const body = sendMoneyBody('wallet1', 'wallet2');
        body.subScenario = 'PERSON_TO_PERSON';
        Object.assign(body.from as Record<string, unknown>, {
            idType: 'BUSINESS',
            idValue: 'PAYER_BIZ',
        });
        Object.assign(body.to as Record<string, unknown>, {
            idType: 'MSISDN',
            idValue: '2769200001',
        });

        const {errors} = await validateSendMoneyRequest(body, false, true, true);

        assert.deepEqual(errors, []);
    });
});

describe('SendMoneyController', () => {

    // The wire accepts a bare array or the wrapped object; what reaches the command must always
    // be the wrapped form, or nothing at all.
    async function acceptPartyExtensionList(
        extensionList: unknown,
    ): Promise<unknown> {
        let captured: PutAcceptPartyCommand | undefined;

        const controller = new SendMoneyController({
            async execute(command: PutAcceptPartyCommand): Promise<unknown> {
                captured = command;
                return {response: {}};
            },
        } as never);

        await controller.put('wallet1', 'transfer-1', {
            acceptParty: true,
            amount: '12.34',
            extensionList,
        } as never);

        return captured?.input.extensionList;
    }

    it('wraps a direct extensionList array before dispatching acceptParty', async () => {
        const extension = [
            {key: 'payerProvidedSchemeFee', value: '10'},
            {key: 'payerProvidedPayerFee', value: '5'},
        ];

        assert.deepEqual(await acceptPartyExtensionList(extension), {extension});
    });

    it('passes a wrapped extensionList through unchanged on acceptParty', async () => {
        const extension = [{key: 'payerProvidedSchemeFee', value: '10'}];

        assert.deepEqual(await acceptPartyExtensionList({extension}), {extension});
    });

    // An empty list carries no extensions but is not a valid ExtensionList, so forwarding it
    // would have the peer reject the whole quote.
    it('drops an empty extensionList array on acceptParty', async () => {
        assert.equal(await acceptPartyExtensionList([]), undefined);
    });

    it('drops a wrapped extensionList holding no extensions on acceptParty', async () => {
        assert.equal(await acceptPartyExtensionList({extension: []}), undefined);
    });

    it('omits an absent extensionList on acceptParty', async () => {
        assert.equal(await acceptPartyExtensionList(undefined), undefined);
    });

    const quoteExtension = [{key: 'audit', value: 'one'}];
    for (const {name, input, expected} of [
        {name: 'wraps an array', input: quoteExtension, expected: {extension: quoteExtension}},
        {name: 'preserves a wrapped list', input: {extension: quoteExtension}, expected: {extension: quoteExtension}},
        {name: 'drops an empty array', input: [], expected: undefined},
        {name: 'drops a wrapped empty list', input: {extension: []}, expected: undefined},
        {name: 'omits an absent list', input: undefined, expected: undefined},
    ]) {
        it(`${name} before dispatching acceptQuote`, async () => {
            let captured: PutAcceptQuoteCommand | undefined;
            const controller = new SendMoneyController({
                async execute(command: PutAcceptQuoteCommand): Promise<unknown> {
                    captured = command;
                    return {response: {}};
                },
            } as never);
            const before = structuredClone(input);
            const request = plainToInstance(PutSendMoneyRequest, {
                acceptQuote: true,
                homeTransactionId: 'home-1',
                extensionList: input,
            });

            await controller.put('wallet1', 'transfer-1', request);

            assert.ok(captured instanceof PutAcceptQuoteCommand);
            assert.deepEqual(captured.input.extensionList, expected);
            assert.equal(captured.input.homeTransactionId, 'home-1');
            assert.deepEqual(input, before);
        });
    }

    it('rejects POST sendmoney when fspiop-source differs from request payer FSP', async () => {
        const controller = new SendMoneyController({
            async execute(): Promise<never> {
                throw new Error('command bus should not be called');
            },
        } as never);

        const request = {
            homeTransactionId: 'home-1',
            from: {
                idType: 'MSISDN',
                idValue: '2769100001',
                fspId: 'wallet1',
            },
            to: {
                idType: 'MSISDN',
                idValue: '2769200001',
                fspId: 'wallet2',
            },
            amountType: 'SEND',
            amount: '10',
            currency: 'USD',
            transactionType: 'TRANSFER',
            subScenario: 'PERSON_TO_PERSON',
        };

        await assert.rejects(
            () => controller.post('wallet2', request as never),
            (error: unknown) => error instanceof FspiopException
                && error.errorDefinition.errorType.code === FspiopErrors.PAYER_PERMISSION_ERROR.errorType.code,
        );
    });

    it('uses idValue during POST processing and only transferId for the response log', async () => {
        const observed: Array<{idValue?: string; transferId?: string}> = [];
        const controller = new SendMoneyController({
            async execute(command: PostSendMoneyCommand): Promise<unknown> {
                observed.push({
                    idValue: MdcContext.get(MdcContext.ID_VALUE),
                    transferId: MdcContext.get(MdcContext.TRANSFER_ID),
                });

                return {response: {transferId: command.input.correlationId}};
            },
        } as never);
        const logger = (controller as unknown as {logger: {log: () => void}}).logger;

        logger.log = (): void => {
            observed.push({
                idValue: MdcContext.get(MdcContext.ID_VALUE),
                transferId: MdcContext.get(MdcContext.TRANSFER_ID),
            });
        };

        await controller.post('wallet1', sendMoneyBody('wallet1', 'wallet2') as never);

        assert.equal(observed.length, 2);
        assert.deepEqual(observed[0], {idValue: '2769100001', transferId: undefined});
        assert.equal(observed[1]?.idValue, undefined);
        assert.match(observed[1]?.transferId ?? '', /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/);
    });
});

describe('SendMoneyController test accept-quote delay', () => {
    function controllerWith(
        payerFsp: string,
        participants: string[],
    ): {controller: SendMoneyController; slept: number[]; order: string[]} {
        const slept: number[] = [];
        const order: string[] = [];
        const bus = {
            async execute(): Promise<unknown> {
                order.push('handler');
                return {response: {transferId: 'transfer-1', from: {fspId: payerFsp}}};
            },
        };
        const delay = new AcceptQuoteTestDelay(30000, participants, async (ms) => {
            order.push('sleep');
            slept.push(ms);
        });

        return {controller: new SendMoneyController(bus as never, delay), slept, order};
    }

    it('holds the accept-quote response for a listed payer, after the transfer has run', async () => {
        const {controller, slept, order} = controllerWith('dfsp1', ['dfsp1']);

        await controller.put('dfsp1', 'transfer-1', {acceptQuote: true} as never);

        assert.deepEqual(slept, [30000]);
        assert.deepEqual(order, ['handler', 'sleep']);
    });

    it('does not hold the response for a payer that is not listed', async () => {
        const {controller, slept} = controllerWith('dfsp2', ['dfsp1']);

        await controller.put('dfsp2', 'transfer-1', {acceptQuote: true} as never);

        assert.deepEqual(slept, []);
    });

    it('never holds the accept-party response', async () => {
        const {controller, slept} = controllerWith('dfsp1', ['dfsp1']);

        await controller.put('dfsp1', 'transfer-1', {acceptParty: true, amount: '10'} as never);

        assert.deepEqual(slept, []);
    });
});
