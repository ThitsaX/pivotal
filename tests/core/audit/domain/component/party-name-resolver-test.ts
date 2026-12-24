import * as assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {PartyNameResolver} from '../../../../../packages/core/audit/domain/component/party-name-resolver';

describe('PartyNameResolver', () => {

    it('prefers a non-blank display name', () => {
        assert.equal(
            PartyNameResolver.resolve({
                displayName: 'Aung Min',
                firstName: 'Other',
                lastName: 'Name',
            }),
            'Aung Min',
        );
    });

    it('prefers an FSPIOP party name when display name is absent', () => {
        assert.equal(
            PartyNameResolver.resolve({
                name: 'Treasury',
                personalInfo: {
                    complexName: {
                        firstName: 'Aung',
                        lastName: 'Min',
                    },
                },
            }),
            'Treasury',
        );
    });

    it('joins first, middle and last names when no display name is available', () => {
        assert.equal(
            PartyNameResolver.resolve({
                firstName: 'Aung',
                middleName: 'Ko',
                lastName: 'Min',
            }),
            'Aung Ko Min',
        );
    });

    it('reads structured names from FSPIOP personalInfo.complexName', () => {
        assert.equal(
            PartyNameResolver.resolve({
                personalInfo: {
                    complexName: {
                        firstName: 'Aung',
                        lastName: 'Min',
                    },
                },
            }),
            'Aung Min',
        );
    });

    it('keeps a last name that already contains the full name', () => {
        assert.equal(
            PartyNameResolver.resolve({
                lastName: 'Aung Min',
            }),
            'Aung Min',
        );
    });

    it('skips missing name parts', () => {
        assert.equal(
            PartyNameResolver.resolve({
                firstName: 'Aung',
                lastName: 'Min',
            }),
            'Aung Min',
        );
    });

    it('falls back to structured names when the display name is blank', () => {
        assert.equal(
            PartyNameResolver.resolve({
                displayName: '   ',
                firstName: 'Aung',
                lastName: 'Min',
            }),
            'Aung Min',
        );
    });

    it('trims and collapses repeated whitespace', () => {
        assert.equal(
            PartyNameResolver.resolve({
                displayName: '  Aung   Min  ',
            }),
            'Aung Min',
        );
    });

    it('preserves Unicode and letter case', () => {
        assert.equal(
            PartyNameResolver.resolve({
                displayName: '  José   García  ',
            }),
            'José García',
        );
    });

    it('returns null when no usable name is available', () => {
        assert.equal(PartyNameResolver.resolve({}), null);
        assert.equal(PartyNameResolver.resolve(null), null);
        assert.equal(PartyNameResolver.resolve(undefined), null);
    });

    it('ignores non-string values instead of converting them', () => {
        assert.equal(
            PartyNameResolver.resolve({
                displayName: 123,
                name: {value: 'Aung'},
                firstName: 'Aung',
                lastName: 'Min',
            }),
            'Aung Min',
        );
    });

    it('discards an overlength candidate and uses the next usable name', () => {
        assert.equal(
            PartyNameResolver.resolve({
                displayName: 'a'.repeat(PartyNameResolver.MAX_LENGTH + 1),
                firstName: 'Aung',
                lastName: 'Min',
            }),
            'Aung Min',
        );
    });

    it('returns null when every candidate is overlength', () => {
        assert.equal(
            PartyNameResolver.resolve({
                displayName: 'a'.repeat(PartyNameResolver.MAX_LENGTH + 1),
            }),
            null,
        );
    });
});
