// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.

/**
 * Chooses the customer name stored on an audit transaction.
 *
 * Prefer a non-blank display name or FSPIOP party name. Otherwise join the
 * available first, middle and last names. Missing, malformed or overlength
 * values become null so audit persistence can continue.
 */
export class PartyNameResolver {

    static readonly MAX_LENGTH = 512;

    static resolve(source: PartyNameResolver.Source | null | undefined): string | null {
        try {
            if (source == null || typeof source !== 'object') {
                return null;
            }

            const preferred = PartyNameResolver.normalize(source.displayName)
                ?? PartyNameResolver.normalize(source.name);

            if (preferred != null) {
                return preferred;
            }

            const complexName = PartyNameResolver.complexName(source);

            return PartyNameResolver.joinNames(
                source.firstName ?? complexName?.firstName,
                source.middleName ?? complexName?.middleName,
                source.lastName ?? complexName?.lastName,
            );
        } catch {
            return null;
        }
    }

    private static complexName(
        source: PartyNameResolver.Source,
    ): PartyNameResolver.ComplexName | undefined {
        const personalInfo = source.personalInfo;

        if (personalInfo == null || typeof personalInfo !== 'object') {
            return undefined;
        }

        const complexName = personalInfo.complexName;

        if (complexName == null || typeof complexName !== 'object') {
            return undefined;
        }

        return complexName;
    }

    private static joinNames(...parts: unknown[]): string | null {
        const names = parts
            .map((part) => PartyNameResolver.normalize(part))
            .filter((part): part is string => part != null);

        if (names.length === 0) {
            return null;
        }

        return PartyNameResolver.normalize(names.join(' '));
    }

    private static normalize(value: unknown): string | null {
        if (typeof value !== 'string') {
            return null;
        }

        const normalized = value.trim().replace(/\s+/g, ' ');

        if (normalized.length === 0 || [...normalized].length > PartyNameResolver.MAX_LENGTH) {
            return null;
        }

        return normalized;
    }
}

export namespace PartyNameResolver {
    export interface ComplexName {
        firstName?: unknown;
        middleName?: unknown;
        lastName?: unknown;
    }

    export interface Source {
        displayName?: unknown;
        name?: unknown;
        firstName?: unknown;
        middleName?: unknown;
        lastName?: unknown;
        personalInfo?: {
            complexName?: ComplexName | null;
        } | null;
    }
}
