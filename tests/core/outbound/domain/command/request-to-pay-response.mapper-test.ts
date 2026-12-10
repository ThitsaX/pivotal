import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {RequestToPayResponseMapper} from '../../../../../packages/core/outbound/domain/command/request-to-pay-response.mapper';
import {
    RequestToPay,
    RequestToPayRole,
    RequestToPayStatus,
} from '../../../../../packages/core/outbound/domain/model';
import {Currency, PartyIdType} from '../../../../../packages/shared/fspiop';

function payeeEntity(): RequestToPay {
    const entity = new RequestToPay();
    entity.id = '1';
    entity.role = RequestToPayRole.Payee;
    entity.fspId = 'wallet2';
    entity.homeId = 'home-r2p-1';
    entity.transactionRequestId = 'tr-1';
    entity.payerFspId = 'wallet1';
    entity.payerIdType = PartyIdType.Msisdn;
    entity.payerIdValue = '231770000001';
    entity.payerIdSubValue = 'sub';
    entity.payeeFspId = 'wallet2';
    entity.payeeIdType = PartyIdType.AccountId;
    entity.payeeIdValue = 'TAX-1';
    entity.payeeDisplayName = 'Revenue';
    entity.amount = '100.00';
    entity.currency = Currency.Usd;
    entity.note = 'tax';
    entity.expiration = new Date('2030-01-01T00:00:00.000Z');
    entity.transactionRequestState = null;
    entity.status = RequestToPayStatus.Open;
    entity.reason = null;
    entity.errorCode = null;
    entity.errorMessage = null;
    entity.requestHash = 'hash';
    entity.openHomeId = 'home-r2p-1';
    entity.completedTransferId = 'xfer-1';
    entity.completedAt = new Date('2030-01-02T00:00:00.000Z');
    entity.createdAt = new Date('2030-01-01T00:00:00.000Z');
    entity.updatedAt = new Date('2030-01-01T01:00:00.000Z');
    return entity;
}

describe('RequestToPayResponseMapper', () => {
    it('maps entity fields onto the bank-facing response', () => {
        const response = RequestToPayResponseMapper.fromEntity(payeeEntity());

        assert.equal(response.transactionRequestId, 'tr-1');
        assert.equal(response.homeR2PTxId, 'home-r2p-1');
        assert.equal(response.status, RequestToPayStatus.Open);
        assert.equal(response.amount, '100.00');
        assert.equal(response.currency, Currency.Usd);
        assert.equal(response.expiration, '2030-01-01T00:00:00.000Z');
        assert.equal(response.note, 'tax');
        assert.equal(response.createdAt, '2030-01-01T00:00:00.000Z');
        assert.equal(response.updatedAt, '2030-01-01T01:00:00.000Z');
        assert.equal(response.transferId, 'xfer-1');
        assert.equal(response.completedAt, '2030-01-02T00:00:00.000Z');

        assert.equal(response.payer.fspId, 'wallet1');
        assert.equal(response.payer.idType, PartyIdType.Msisdn);
        assert.equal(response.payer.idValue, '231770000001');
        assert.equal(response.payer.idSubValue, 'sub');

        assert.equal(response.payee.fspId, 'wallet2');
        assert.equal(response.payee.idType, PartyIdType.AccountId);
        assert.equal(response.payee.idValue, 'TAX-1');
        assert.equal(response.payee.displayName, 'Revenue');
    });

    it('omits optional nulls from the response', () => {
        const entity = payeeEntity();
        entity.homeId = null;
        entity.note = null;
        entity.payerIdSubValue = null;
        entity.payeeDisplayName = null;
        entity.completedTransferId = null;
        entity.completedAt = null;

        const response = RequestToPayResponseMapper.fromEntity(entity);

        assert.equal(response.homeR2PTxId, '');
        assert.equal(response.note, undefined);
        assert.equal(response.payer.idSubValue, undefined);
        assert.equal(response.payee.displayName, undefined);
        assert.equal(response.transferId, undefined);
        assert.equal(response.completedAt, undefined);
    });
});
