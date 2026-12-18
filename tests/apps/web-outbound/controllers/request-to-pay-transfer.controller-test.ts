import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {METHOD_METADATA, PATH_METADATA} from '@nestjs/common/constants';
import {RequestMethod} from '@nestjs/common';
import {RequestToPayTransferController} from '../../../../packages/apps/web-outbound/controllers/request-to-pay-transfer.controller';
import {IS_SIGNED_GET_KEY} from '../../../../packages/apps/web-outbound/component/signed-transfer-status.decorator';

describe('RequestToPayTransferController', () => {
    it('registers a signed GET /secured/requesttopaytransfer/:transactionRequestId route', () => {
        assert.equal(
            Reflect.getMetadata(PATH_METADATA, RequestToPayTransferController),
            'secured/requesttopaytransfer',
        );
        assert.equal(
            Reflect.getMetadata(IS_SIGNED_GET_KEY, RequestToPayTransferController.prototype.get),
            true,
        );
        assert.equal(
            Reflect.getMetadata(PATH_METADATA, RequestToPayTransferController.prototype.get),
            ':transactionRequestId',
        );
        assert.equal(
            Reflect.getMetadata(METHOD_METADATA, RequestToPayTransferController.prototype.get),
            RequestMethod.GET,
        );
    });
});
