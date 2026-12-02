import {auditWriterStub} from '../../../../support/activity-audit-stub';
import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {BadRequestException, ConflictException} from '@nestjs/common';
import {RoleRepository} from '../../../../../packages/core/auth/domain';
import {CreateRoleCommand, CreateRoleHandler} from '../../../../../packages/core/auth/domain/command';
import {Role} from '../../../../../packages/core/auth/domain/model';

interface State {
    rolesByCode: Map<string, Role>;
    rolesByName: Map<string, Role>;
    saved:       Role[];
}

function freshState(): State {
    return {rolesByCode: new Map(), rolesByName: new Map(), saved: []};
}

function makeHandler(state: State): CreateRoleHandler {
    const repo = {
        async findByCode(code: string): Promise<Role | null> {
            return state.rolesByCode.get(code) ?? null;
        },
        async findByName(name: string): Promise<Role | null> {
            return state.rolesByName.get(name) ?? null;
        },
        async save(role: Role): Promise<Role> {
            role.id = `role-${state.saved.length + 1}`;
            state.saved.push(role);
            state.rolesByCode.set(role.code, role);
            state.rolesByName.set(role.name, role);
            return role;
        },
    } as unknown as RoleRepository;

    return new CreateRoleHandler(repo, auditWriterStub);
}

describe('CreateRoleHandler', () => {

    it('creates a non-system HUB role with the given fields', async () => {

        const state = freshState();
        const output = await makeHandler(state).execute(new CreateRoleCommand(
            new CreateRoleCommand.Input('AUDITOR', 'Auditor', 'HUB', 'Read-only review'),
        ));

        assert.equal(state.saved.length, 1);
        assert.equal(state.saved[0].code, 'AUDITOR');
        assert.equal(state.saved[0].name, 'Auditor');
        assert.equal(state.saved[0].scope, 'HUB');
        assert.equal(state.saved[0].description, 'Read-only review');
        assert.equal(state.saved[0].isSystem, false);
        assert.equal(output.role.id, 'role-1');
    });

    it('persists DFSP scope when chosen', async () => {

        const state = freshState();
        const output = await makeHandler(state).execute(new CreateRoleCommand(
            new CreateRoleCommand.Input('DFSP_AUDIT', 'DFSP Audit', 'DFSP', null),
        ));

        assert.equal(output.role.scope, 'DFSP');
    });

    it('accepts a null description', async () => {

        const state = freshState();
        const output = await makeHandler(state).execute(new CreateRoleCommand(
            new CreateRoleCommand.Input('OPS', 'Operator', 'HUB', null),
        ));

        assert.equal(output.role.description, null);
    });

    it('normalizes role codes before uniqueness check and save', async () => {

        const state = freshState();
        await makeHandler(state).execute(new CreateRoleCommand(
            new CreateRoleCommand.Input('  t   t  ', 'Operator', 'HUB', null),
        ));

        assert.equal(state.saved[0].code, 'T T');
        assert.ok(state.rolesByCode.has('T T'));
    });

    it('rejects blank role codes after normalization', async () => {

        const state = freshState();

        await assert.rejects(
            makeHandler(state).execute(new CreateRoleCommand(
                new CreateRoleCommand.Input('   ', 'Operator', 'HUB', null),
            )),
            (error: unknown) => error instanceof BadRequestException
                && (error.getResponse() as {code: string}).code === 'ADMIN_ROLE_CODE_REQUIRED',
        );

        assert.equal(state.saved.length, 0);
    });

    it('rejects duplicate display names', async () => {

        const state = freshState();
        state.rolesByName.set('Auditor', new Role('AUDITOR', 'Auditor', 'HUB', null, false, 'role-existing'));

        await assert.rejects(
            makeHandler(state).execute(new CreateRoleCommand(
                new CreateRoleCommand.Input('AUDITOR_2', 'Auditor', 'HUB', null),
            )),
            (error: unknown) => error instanceof ConflictException
                && (error.getResponse() as {code: string}).code === 'ADMIN_ROLE_NAME_TAKEN',
        );

        assert.equal(state.saved.length, 0);
    });

    it('rejects 409 ROLE_CODE_TAKEN when the code already exists', async () => {

        const state = freshState();
        state.rolesByCode.set('AUDITOR', new Role('AUDITOR', 'Existing', 'HUB', null, false, 'role-existing'));

        await assert.rejects(
            makeHandler(state).execute(new CreateRoleCommand(
                new CreateRoleCommand.Input('  auditor  ', 'New', 'HUB', null),
            )),
            (error: unknown) => error instanceof ConflictException
                && (error.getResponse() as {code: string}).code === 'ADMIN_ROLE_CODE_TAKEN',
        );
    });
});
