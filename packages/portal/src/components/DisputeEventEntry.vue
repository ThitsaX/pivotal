<!-- SPDX-License-Identifier: Apache-2.0 -->
<script setup lang="ts">
import {computed} from 'vue';
import {authorName, disputeBadge, disputeLabel, type DisputeCase, type DisputeEvent} from '../modules/audit/disputes';
import DisputeEvidenceButton from './DisputeEvidenceButton.vue';

const props = defineProps<{event: DisputeEvent; transfer: DisputeCase; timeZone: string; participantName: (id: string) => string; comment?: boolean}>();

const eventLabels: Record<DisputeEvent['action'], string> = {
    automatic: 'Possible dispute flagged',
    migrated: 'Existing dispute imported',
    report: 'Dispute reported',
    assign: 'Dispute confirmed and assigned',
    'submit-resolution': 'Resolution submitted',
    'submit-debit-cancel': 'Debit cancellation submitted',
    approve: 'Submission approved',
    reject: 'Submission rejected',
    comment: 'Comment',
};

const actor = computed(() => {
    if (['automatic', 'migrated'].includes(props.event.action)) return 'System';
    return authorName(props.event, props.participantName);
});
const initials = computed(() => {
    const parts = actor.value.split('@')[0].split(/[. _-]+/).filter(Boolean);
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
});
const timestamp = computed(() => new Intl.DateTimeFormat(undefined, {
    timeZone: props.timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
}).format(new Date(props.event.createdAt)));
</script>

<template>
    <div>
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <div class="flex min-w-0 items-center gap-2">
                <span aria-hidden="true" class="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-sky-100 text-xs font-bold text-sky-800">{{ initials }}</span>
                <div class="break-all">
                    <p class="font-semibold text-ink">{{ actor }}</p>
                    <p v-if="!comment" class="text-xs text-slate-600">{{ eventLabels[event.action] }}</p>
                </div>
            </div>
            <time :datetime="event.createdAt" class="text-xs text-slate-600">{{ timestamp }}</time>
        </div>
        <p v-if="!comment && event.toStatus && event.fromStatus !== event.toStatus" class="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
            <template v-if="event.fromStatus">
                <span class="rounded-md border px-2 py-1" :class="disputeBadge(event.fromStatus)">{{ event.fromStatus }}</span>
                →
            </template>
            <span class="rounded-md border px-2 py-1" :class="disputeBadge(event.toStatus)">{{ event.toStatus }}</span>
        </p>
        <p v-if="!comment && (event.resolution || event.type)" class="mt-1 text-xs text-slate-600">
            {{ disputeLabel(event.resolution ?? event.type) }}
        </p>
        <p v-if="event.note" class="mt-2 whitespace-pre-wrap break-words text-sm text-slate-700">{{ event.note }}</p>
        <ul v-if="event.evidence.length" class="mt-2 flex flex-wrap gap-2">
            <li v-for="file in event.evidence" :key="file.id">
                <DisputeEvidenceButton :transfer-id="transfer.transferId" :file="file" />
            </li>
        </ul>
    </div>
</template>
