import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ParticipantGroupVisibility } from '../../../../packages/apps/web-outbound/component/participant-group-visibility';

describe('ParticipantGroupVisibility', () => {
    const list = [{fspId: 'live1'}, {fspId: 'test1'}, {fspId: 'test2'}];
    it('preserves existing behavior when unconfigured', () => {
        assert.equal(ParticipantGroupVisibility.fromConfig().filter(list, 'anything'), list);
    });
    it('filters by default and configured visibility without changing its input', () => {
        const policy = ParticipantGroupVisibility.fromConfig(
            'fut:test1; cug:test2', 'live', 'live:live; fut:live,cug,fut; cug:live,cug');
        assert.deepEqual(policy.filter(list), [list[0]]);
        assert.deepEqual(policy.filter(list, 'fut'), list);
        assert.deepEqual(policy.filter(list, 'cug'), [list[0], list[2]]);
        assert.equal(list.length, 3);
        assert.throws(() => policy.filter(list, 'unknown'), /Unknown participant group/);
    });
    it('rejects incomplete or inconsistent configuration at startup', () => {
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:test1'), /must all be set/);
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:test1;cug:test1', 'live', 'live:live;fut:fut;cug:cug'), /multiple groups/);
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:test1', 'live', 'live:live;fut:missing'), /Unknown visible/);
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:test1', 'live', 'live:live'), /Missing visibility/);
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:', 'live', 'live:live;fut:fut'), /Invalid/);
    });
});
