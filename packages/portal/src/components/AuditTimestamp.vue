<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright 2024-2026 ThitsaWorks Pte. Ltd. -->

<script setup lang="ts">
import {computed} from 'vue';
import {formatAuditDateTime} from '../modules/audit/date-time';

const props = withDefaults(defineProps<{
    value: unknown;
    formatter: Intl.DateTimeFormat;
    textClass?: string;
}>(), {textClass: 'text-[11px] leading-4'});

const iso = computed(() => typeof props.value === 'string' ? props.value : undefined);
const timestamp = computed(() => formatAuditDateTime(iso.value, props.formatter));
</script>

<template>
    <div class="space-y-1">
        <time v-if="timestamp" class="block text-slate-700" :class="textClass" :datetime="iso" :title="iso">
            {{ timestamp.date }} {{ timestamp.time }}
        </time>
        <p v-else class="text-slate-700" :class="textClass">-</p>
        <span
            v-if="timestamp"
            class="inline-flex rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700"
        >
            {{ timestamp.zone }}
        </span>
    </div>
</template>
