<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright 2024-2026 ThitsaWorks Pte. Ltd. -->

<script setup lang="ts">
import {computed, onMounted, reactive, ref, watch} from 'vue';
import {RouterLink} from 'vue-router';
import {apiClient} from '../../api/client';
import AuditTimestamp from '../../components/AuditTimestamp.vue';
import TimeZoneSelector from '../../components/TimeZoneSelector.vue';
import {activityLocalTime, activityTimeFormatter, activityTimeToUtc} from '../../modules/audit/activity-time';
import {auditDateTimeFormatter} from '../../modules/audit/date-time';
import {menuStore} from '../../stores/menu.store';

const props = defineProps<{selectedTimeZone: string}>();
const emit = defineEmits<{ 'update:selectedTimeZone': [value: string] }>();
const timeFormatter = computed(() => activityTimeFormatter(props.selectedTimeZone));
const displayTimeFormatter = computed(() => auditDateTimeFormatter(props.selectedTimeZone));

const actions: Record<string, string> = {
    'USER.CREATE': 'Create user',
    'USER.UPDATE': 'Update user',
    'USER.FSP_UPDATE': 'Reassign user FSP',
    'USER.DEACTIVATE': 'Deactivate user',
    'USER.PASSWORD_RESET': 'Reset user password',
    'ROLE.CREATE': 'Create role',
    'ROLE.UPDATE': 'Update role',
    'ROLE.DELETE': 'Delete role',
    'ROLE.PERMISSIONS_UPDATE': 'Update role permissions',
    'AUTH.LOGIN': 'Sign in',
    'AUTH.LOGOUT': 'Sign out',
    'AUTH.PASSWORD_CHANGE': 'Change password',
    'AUTH.ATTEMPT_LOCK': 'Lock account',
    'PARTICIPANT.ACCESS_KEY_UPDATE': 'Update access key',
    'PARTICIPANT.JWS_POLICY_UPDATE': 'Update JWS policy',
    'CERTIFICATE.ENROLL': 'Enroll certificate',
    'CERTIFICATE.REVOKE': 'Revoke certificate',
    'PARTICIPANT.ONBOARD': 'Onboard participant',
    'PARTICIPANT.CURRENCY_ADD': 'Add participant currency',
    'PARTICIPANT.ENDPOINT_UPDATE': 'Register callback endpoints',
    'HUB.CURRENCY_ADD': 'Add Hub currency',
    'HUB.SIGNING_KEY_UPDATE': 'Register Hub JWS public key',
    'PARTICIPANT.SIGNING_KEYS_UPDATE': 'Register participant signing keys',
    'PARTICIPANT.SIGNING_KEY_GENERATE': 'Generate signing key',
    'REPORT.REQUEST': 'Request report',
    'REPORT.DOWNLOAD_URL_ISSUE': 'Issue report download link',
    'REPORT.DOWNLOAD': 'Serve report download',
};

const outcomes = {
    SUCCESS: 'bg-emerald-50 text-emerald-800',
    FAILURE: 'bg-red-50 text-red-800',
    DENIED: 'bg-amber-50 text-amber-900',
    UNKNOWN: 'bg-slate-100 text-slate-700',
};

const resourceTypes = {
    CERTIFICATE: 'Certificate',
    CURRENCY: 'Currency',
    PARTICIPANT: 'Participant',
    REPORT: 'Report',
    ROLE: 'Role',
    SESSION: 'Session',
    SIGNING_KEY: 'Signing key',
    USER: 'User',
};

interface ActivityEvent {
    id: string;
    createdAt: string;
    actorUserId: string | null;
    actorEmail: string | null;
    fspId: string | null;
    actionCode: string;
    resourceType: string;
    resourceId: string | null;
    targetFspId: string | null;
    outcome: keyof typeof outcomes;
    reason: string | null;
    errorCode: string | null;
    transferId: string | null;
}

interface ActivityDetail extends ActivityEvent {
    valueChanged: Record<string, {old: unknown; new: unknown; redacted?: true}> | null;
}

interface ActivityPage {
    items: ActivityEvent[];
    nextCursor: string | null;
}

const dates = reactive({
    from: {local: '', utc: null as string | null},
    to: {local: '', utc: null as string | null},
});
const filters = reactive({
    actionCode: '',
    outcome: '',
    targetFspId: '',
    resourceType: '',
    resourceId: '',
    actorUserId: '',
    transferId: '',
});
const additionalFilters = [
    {key: 'resourceId', label: 'Resource ID', maxLength: 128},
    {key: 'actorUserId', label: 'Editor ID', maxLength: 19},
    {key: 'transferId', label: 'Transfer ID', maxLength: 128},
] as const;

const page = ref<ActivityPage>({items: [], nextCursor: null});
const cursors = ref<(string | null)[]>([null]);
const loading = ref(false);
const loadError = ref('');
const expanded = ref<string | null>(null);
const detail = ref<ActivityDetail | null>(null);
const detailError = ref('');
const transactionsAvailable = computed(() =>
    menuStore.state.groups.some((group) => group.menus.some((menu) => menu.key === 'transactions')));

let appliedFilters = new URLSearchParams();
const dayMs = 24 * 60 * 60 * 1000;

function updateDate(bound: keyof typeof dates, event: Event): void {
    const local = (event.target as HTMLInputElement).value;
    dates[bound] = {local, utc: activityTimeToUtc(local, timeFormatter.value)};
}

watch(timeFormatter, (formatter) => {
    for (const bound of Object.values(dates)) {
        if (bound.utc == null) {
            bound.utc = activityTimeToUtc(bound.local, formatter);
        } else {
            bound.local = activityLocalTime(new Date(bound.utc), formatter);
        }
    }
});

function formatValue(value: unknown): string {
    if (value == null) {
        return '—';
    }
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

async function load(next: (string | null)[], criteria = appliedFilters): Promise<void> {
    if (loading.value) {
        return;
    }
    loading.value = true;
    loadError.value = '';
    expanded.value = null;
    try {
        const query = new URLSearchParams(criteria);
        const cursor = next[next.length - 1];
        if (cursor !== null) {
            query.set('cursor', cursor);
        }
        page.value = await apiClient.get<ActivityPage>(`/audit/activity?${query}`);
        appliedFilters = criteria;
        cursors.value = next;
    } catch (error) {
        loadError.value = error instanceof Error ? error.message : 'Could not load activity.';
    } finally {
        loading.value = false;
    }
}

function search(): void {
    if (Object.values(dates).some(({local, utc}) => local !== '' && utc == null)) {
        loadError.value = `Enter a valid date and time in ${props.selectedTimeZone}.`;
        return;
    }

    const criteria = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
        if (value.trim() !== '') {
            criteria.set(key, value.trim());
        }
    }

    const end = dates.to.utc ?? new Date().toISOString();
    const start = dates.from.utc ?? new Date(Date.parse(end) - dayMs).toISOString();
    criteria.set('from', start);
    criteria.set('to', end);
    void load([null], criteria);
}

async function toggleDetail(id: string): Promise<void> {
    if (expanded.value === id) {
        expanded.value = null;
        return;
    }

    expanded.value = id;
    detail.value = null;
    detailError.value = '';
    try {
        const result = await apiClient.get<ActivityDetail>(`/audit/activity/${encodeURIComponent(id)}`);
        if (expanded.value === id) {
            detail.value = result;
        }
    } catch (error) {
        if (expanded.value === id) {
            detailError.value = error instanceof Error ? error.message : 'Could not load event details.';
        }
    }
}

onMounted(search);
</script>

<template>
    <section class="space-y-5">
        <header class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h1 class="text-2xl font-semibold text-ink">Activity Audit</h1>
            <TimeZoneSelector
                class="max-w-[13rem]"
                :model-value="selectedTimeZone"
                compact
                @update:model-value="emit('update:selectedTimeZone', $event)"
            />
        </header>

        <form class="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-soft" @submit.prevent="search">
            <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <label class="audit-field">
                    From ({{ selectedTimeZone }})
                    <input :value="dates.from.local" type="datetime-local" step="1" @input="updateDate('from', $event)">
                </label>
                <label class="audit-field">
                    To ({{ selectedTimeZone }})
                    <input :value="dates.to.local" type="datetime-local" step="1" @input="updateDate('to', $event)">
                </label>
                <div class="audit-field">
                    <label for="activity-action">Action</label>
                    <select id="activity-action" v-model="filters.actionCode">
                        <option value="">All actions</option>
                        <option v-for="(label, code) in actions" :key="code" :value="code">{{ label }}</option>
                    </select>
                </div>
                <div class="audit-field">
                    <label for="activity-outcome">Outcome</label>
                    <select id="activity-outcome" v-model="filters.outcome">
                        <option value="">All outcomes</option>
                        <option v-for="(_, outcome) in outcomes" :key="outcome" :value="outcome">{{ outcome }}</option>
                    </select>
                </div>
                <label class="audit-field">
                    Affected FSP
                    <input v-model="filters.targetFspId" type="text" maxlength="128">
                </label>
            </div>
            <details>
                <summary class="cursor-pointer text-sm font-medium text-slate-700">More filters</summary>
                <div class="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <div class="audit-field">
                        <label for="activity-resource-type">Resource type</label>
                        <select id="activity-resource-type" v-model="filters.resourceType">
                            <option value="">All resource types</option>
                            <option v-for="(label, type) in resourceTypes" :key="type" :value="type">{{ label }}</option>
                        </select>
                    </div>
                    <label v-for="field in additionalFilters" :key="field.key" class="audit-field">
                        {{ field.label }}
                        <input v-model="filters[field.key]" type="text" :maxlength="field.maxLength">
                    </label>
                </div>
            </details>
            <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                <button type="submit" class="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" :disabled="loading">
                    Search
                </button>
                <span class="text-xs text-slate-500">Defaults to the last 24 hours. Choose up to 31 days.</span>
            </div>
        </form>

        <div class="rounded-2xl border border-slate-200 bg-white shadow-soft" :aria-busy="loading">
            <p v-if="loadError" class="rounded-t-2xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{{ loadError }}</p>
            <div class="overflow-x-auto">
                <table class="w-full text-left text-sm">
                    <caption class="sr-only">Activity history</caption>
                    <thead class="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                        <tr>
                            <th v-for="heading in ['Date/Time', 'Editor', 'Actor organisation', 'Action', 'Resource', 'Affected FSP', 'Outcome']"
                                :key="heading" scope="col" class="px-4 py-3">{{ heading }}</th>
                            <th scope="col" class="px-4 py-3"><span class="sr-only">Details</span></th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100 text-ink">
                        <tr v-if="loading || page.items.length === 0">
                            <td colspan="8" class="px-4 py-8 text-center text-slate-500">
                                {{ loading ? 'Loading activity…' : 'No activity found.' }}
                            </td>
                        </tr>
                        <template v-for="event in loading ? [] : page.items" :key="event.id">
                            <tr>
                                <td class="whitespace-nowrap px-4 py-3 tabular-nums">
                                    <AuditTimestamp
                                        :value="event.createdAt"
                                        :formatter="displayTimeFormatter"
                                        text-class="text-sm leading-5"
                                    />
                                </td>
                                <td class="px-4 py-3">
                                    {{ event.actorEmail ?? (event.actorUserId == null ? 'Unknown editor' : 'User unavailable') }}
                                    <div v-if="event.actorUserId != null" class="text-xs text-slate-500">{{ event.actorUserId }}</div>
                                </td>
                                <td class="px-4 py-3">{{ event.fspId ?? 'Unknown' }}</td>
                                <td class="px-4 py-3" :title="event.actionCode">{{ actions[event.actionCode] ?? event.actionCode }}</td>
                                <td class="px-4 py-3">
                                    {{ event.resourceType }}<span v-if="event.resourceId" class="block break-all text-xs text-slate-500">{{ event.resourceId }}</span>
                                </td>
                                <td class="px-4 py-3">{{ event.targetFspId ?? '—' }}</td>
                                <td class="px-4 py-3">
                                    <span class="rounded-full px-2 py-1 text-xs font-medium" :class="outcomes[event.outcome]">{{ event.outcome }}</span>
                                </td>
                                <td class="px-4 py-3">
                                    <button type="button" class="font-semibold text-accent underline-offset-4 hover:underline"
                                            :aria-expanded="expanded === event.id" :aria-controls="`activity-${event.id}`"
                                            @click="toggleDetail(event.id)">
                                        {{ expanded === event.id ? 'Hide' : 'Details' }}
                                    </button>
                                </td>
                            </tr>
                            <tr v-if="expanded === event.id" :id="`activity-${event.id}`" class="bg-slate-50">
                                <td colspan="8" class="space-y-3 px-4 py-4">
                                    <p v-if="detailError" role="alert" class="text-red-700">{{ detailError }}</p>
                                    <p v-else-if="detail == null" class="text-slate-500">Loading details…</p>
                                    <template v-else>
                                        <p v-if="detail.reason">{{ detail.reason }} <code v-if="detail.errorCode">{{ detail.errorCode }}</code></p>
                                        <p class="text-slate-600">
                                            <RouterLink v-if="detail.transferId && transactionsAvailable"
                                                        :to="{path: '/views/transactions', query: {transferId: detail.transferId}}"
                                                        class="font-medium text-accent underline">
                                                Transfer {{ detail.transferId }}
                                            </RouterLink>
                                            <span v-else>{{ detail.transferId ?? 'No linked transfer' }}</span>
                                        </p>
                                        <p v-if="detail.valueChanged == null" class="text-slate-600">No field changes were recorded.</p>
                                        <p v-else-if="Object.keys(detail.valueChanged).length === 0" class="text-slate-600">No audited fields changed.</p>
                                        <table v-else class="w-full text-left text-sm">
                                            <caption class="sr-only">Field changes</caption>
                                            <thead class="text-xs uppercase text-slate-600">
                                                <tr>
                                                    <th scope="col" class="py-1 pr-4">Field</th>
                                                    <th scope="col" class="py-1 pr-4">Previous</th>
                                                    <th scope="col" class="py-1">New</th>
                                                </tr>
                                            </thead>
                                            <tbody class="divide-y divide-slate-200">
                                                <tr v-for="(change, name) in detail.valueChanged" :key="name">
                                                    <th scope="row" class="py-2 pr-4 align-top font-medium">{{ name }}</th>
                                                    <td v-if="change.redacted" colspan="2" class="py-2 text-slate-600">Redacted</td>
                                                    <template v-else>
                                                        <td class="py-2 pr-4 align-top"><pre class="whitespace-pre-wrap break-all">{{ formatValue(change.old) }}</pre></td>
                                                        <td class="py-2 align-top"><pre class="whitespace-pre-wrap break-all">{{ formatValue(change.new) }}</pre></td>
                                                    </template>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </template>
                                </td>
                            </tr>
                        </template>
                    </tbody>
                </table>
            </div>
            <nav class="flex items-center justify-end gap-3 border-t border-slate-200 px-4 py-3 text-sm" aria-label="Activity pages">
                <button type="button" class="page-button" :disabled="loading || cursors.length === 1"
                        @click="load(cursors.slice(0, -1))">Previous</button>
                <span class="text-slate-600">Page {{ cursors.length }}</span>
                <button type="button" class="page-button" :disabled="loading || page.nextCursor == null"
                        @click="load([...cursors, page.nextCursor])">Next</button>
            </nav>
        </div>
    </section>
</template>

<style scoped>
.audit-field {
    @apply flex min-w-0 flex-col gap-1 text-sm font-medium text-slate-700;
}
.audit-field input,
.audit-field select {
    @apply rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-normal text-ink;
}
.page-button {
    @apply rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-ink hover:border-accent disabled:opacity-40;
}
</style>
