// SPDX-License-Identifier: Apache-2.0
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {DisputeRepository} from '../../../../../packages/core/audit/domain/dispute/dispute.repository';

describe('DisputeRepository.queueDetails', () => {
    for (const action of ['submit-resolution', 'submit-debit-cancel']) {
        it(`identifies the maker of ${action} for numeric and string MySQL comparison results`, async () => {
            const events = ['0', '1', 0, 1, null].map((own, index) => ({
                transferId: String(index), action, actorFspId: 'payee', own,
            }));
            const repository = new DisputeRepository({query: async () => events} as never);
            const rows = events.map(({transferId}) => ({correlationId: transferId}));
            const details = await repository.queueDetails([...rows, {correlationId: 'no-submission'}], {
                id: '1001', fspId: 'payee', role: 'DFSP_ADMIN', maker: true, checker: true,
            });
            assert.deepEqual(details.map(row => row.submittedByMe), [false, true, false, true, false, false]);
        });
    }
});
