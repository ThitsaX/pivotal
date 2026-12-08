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
        assert.deepEqual(policy.filter(list, 'test1'), list);
        assert.deepEqual(policy.filter(list, 'test2'), [list[0], list[2]]);
        assert.deepEqual(policy.filter(list, 'live1'), [list[0]]);
        assert.deepEqual(policy.filter(list, 'unknown'), [list[0]]);
        assert.equal(list.length, 3);
    });
    it('defaults groups without visibility rules to seeing only their own group', () => {
        const policy = ParticipantGroupVisibility.fromConfig('fut:test1;cug:test2', 'live', 'fut:fut,live');
        assert.deepEqual(policy.filter(list), [list[0]]);
        assert.deepEqual(policy.filter(list, 'test1'), [list[0], list[1]]);
        assert.deepEqual(policy.filter(list, 'test2'), [list[2]]);
        const noRules = ParticipantGroupVisibility.fromConfig('fut:test1;cug:test2', 'live');
        assert.deepEqual(noRules.filter(list, 'test1'), [list[1]]);
    });
    it('does not filter if groups are absent even when other settings exist', () => {
        assert.equal(ParticipantGroupVisibility.fromConfig(undefined, 'live', 'fut:live').filter(list), list);
    });
    it('treats a removed participant as a member of the default group', () => {
        const policy = ParticipantGroupVisibility.fromConfig('fut:test1', 'live', 'fut:live,fut');
        assert.deepEqual(policy.filter(list), [list[0], list[2]]);
        assert.deepEqual(policy.filter(list, 'test1'), list);
    });
    it('rejects incomplete or inconsistent configuration at startup', () => {
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:test1'), /PARTICIPANT_GROUP_DEFAULT is required/);
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:test1;cug:test1', 'live', 'live:live;fut:fut;cug:cug'), /multiple groups/);
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:test1', 'live', 'live:live;fut:missing'), /Unknown visible/);
        assert.throws(() => ParticipantGroupVisibility.fromConfig('fut:', 'live', 'live:live;fut:fut'), /Invalid/);
    });
});
