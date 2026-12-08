// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import { Dfsp } from '@core/outbound/domain';
import { FspiopErrors, FspiopException } from '@shared/fspiop';

export class ParticipantGroupVisibility {
    private constructor(
        private readonly defaultGroup?: string,
        private readonly participantGroups = new Map<string, string>(),
        private readonly visibility = new Map<string, Set<string>>(),
    ) {}

    static fromConfig(groups?: string, defaultGroup?: string, visibility?: string): ParticipantGroupVisibility {
        const values = [groups, defaultGroup, visibility].map(value => value?.trim() || undefined);
        if (values.every(value => value === undefined)) return new ParticipantGroupVisibility();
        if (values.some(value => value === undefined)) {
            throw new Error('PARTICIPANT_GROUPS, PARTICIPANT_GROUP_DEFAULT and PARTICIPANT_GROUP_VISIBILITY must all be set together.');
        }

        const defaultName = values[1]!;
        if (!/^[a-zA-Z0-9_-]+$/.test(defaultName)) throw new Error('Invalid PARTICIPANT_GROUP_DEFAULT.');
        const participants = new Map<string, string>();
        const knownGroups = new Set<string>([defaultName]);
        for (const [group, members] of ParticipantGroupVisibility.parseEntries(values[0]!, 'PARTICIPANT_GROUPS')) {
            if (knownGroups.has(group)) throw new Error(`Duplicate or default participant group: ${group}`);
            knownGroups.add(group);
            for (const member of members) {
                if (participants.has(member)) throw new Error(`Participant belongs to multiple groups: ${member}`);
                participants.set(member, group);
            }
        }
        const rules = new Map<string, Set<string>>();
        for (const [group, visibleGroups] of ParticipantGroupVisibility.parseEntries(values[2]!, 'PARTICIPANT_GROUP_VISIBILITY')) {
            if (!knownGroups.has(group) || rules.has(group)) throw new Error(`Unknown or duplicate visibility group: ${group}`);
            for (const visible of visibleGroups) {
                if (!knownGroups.has(visible)) throw new Error(`Unknown visible participant group: ${visible}`);
            }
            rules.set(group, new Set(visibleGroups));
        }
        for (const group of knownGroups) {
            if (!rules.has(group)) throw new Error(`Missing visibility rule for group: ${group}`);
        }
        return new ParticipantGroupVisibility(defaultName, participants, rules);
    }

    filter(list: Dfsp[], requestedGroup?: string): Dfsp[] {
        if (this.defaultGroup === undefined) return list;
        const group = requestedGroup?.trim() || this.defaultGroup;
        const visible = this.visibility.get(group);
        if (!visible) throw new FspiopException(FspiopErrors.MALFORMED_SYNTAX, `Unknown participant group: ${group}`);
        return list.filter(dfsp => visible.has((dfsp.fspId && this.participantGroups.get(dfsp.fspId)) || this.defaultGroup!));
    }

    private static parseEntries(raw: string, name: string): Array<[string, string[]]> {
        return raw.split(';').map(entry => {
            const parts = entry.split(':');
            const key = parts[0]?.trim();
            const items = parts[1]?.split(',').map(item => item.trim());
            if (parts.length !== 2 || !key || !/^[a-zA-Z0-9_-]+$/.test(key) || !items?.length || items.some(item => !item)) {
                throw new Error(`Invalid ${name} entry: ${entry}`);
            }
            return [key, items];
        });
    }
}
