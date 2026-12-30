<!-- SPDX-License-Identifier: Apache-2.0 -->
<script setup lang="ts">
import {computed} from 'vue';
import type {DisputeCase} from '../modules/audit/disputes';
import DisputeEventEntry from './DisputeEventEntry.vue';

const props = defineProps<{record: DisputeCase; timeZone: string; participantName: (id: string) => string; comments?: boolean}>();
const entries = computed(() => props.comments ? props.record.comments : props.record.history);
</script>

<template>
    <ol v-if="entries.length" class="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
        <li v-for="entry in entries" :key="entry.id" class="p-3">
            <DisputeEventEntry :event="entry" :transfer="record" :time-zone="timeZone" :participant-name="participantName" :comment="comments" />
        </li>
    </ol>
    <p v-else class="text-sm text-slate-600">{{ comments ? 'No comments yet.' : 'No history yet.' }}</p>
</template>
