<!-- SPDX-License-Identifier: Apache-2.0 -->
<script setup lang="ts">
import {computed, nextTick, onActivated, onDeactivated, ref, watch} from 'vue';
import {RouterLink, useRoute, useRouter} from 'vue-router';
import {apiClient} from '../../api/client';
import DisputeCasePanel from '../../components/DisputeCasePanel.vue';
import {
    DISPUTE_ACTION_LABELS, DISPUTE_RESOLUTIONS, DISPUTE_STATUS, authorName, type DisputeAuthor, DISPUTE_TYPES, disputeBadge, disputeLabel, ownerLabel, saveDisputeFile,
    type DisputeCaseOpening, type DisputeOwner, type DisputeResolution, type DisputeStatus, type DisputeType,
} from '../../modules/audit/disputes';
import {pendingBadges, refreshPendingBadges, resolveDisputeView, type DisputeTab} from '../../modules/audit/dispute-views';
import {fetchAuditFspOptions, type AuditFspOption} from '../../modules/audit/fsp-options-api';
import type {PageInfo} from '../../modules/audit/types';
import {authStore} from '../../stores/auth.store';

const props = defineProps<{selectedTimeZone: string}>();
const route = useRoute();
const router = useRouter();

interface DisputeRow {
    version: number;
    reportedBy: string | null;
    submittedBy: DisputeAuthor | null;
    submittedByMe: boolean;
    resolvedBy: DisputeAuthor | null;
    disputeResolvedAt: string | null;
    commentCount: number;
    historyCount: number;
    lastRejection: string | null;
    correlationId: string;
    payerFsp: string;
    payeeFsp: string;
    transferAmount: number | null;
    transferCurrency: string | null;
    payeeDispute: boolean;
    payerDispute: boolean;
    disputeResolutionStatus: DisputeStatus;
    disputeResolution: DisputeResolution | null;
    disputeType: DisputeType;
    disputeOwner: DisputeOwner | null;
    transactionStartAt: string;
}

interface QueueFilters {
    transferId: string;
    payerFsp: string;
    payeeFsp: string;
    type: DisputeType | '';
    status: DisputeStatus | '';
    resolution: DisputeResolution | '';
    payeeDispute: string;
    payerDispute: string;
    from: string;
    to: string;
}

function emptyFilters(): QueueFilters {
    return {
        transferId: '', payerFsp: '', payeeFsp: '', type: '', status: '', resolution: '',
        payeeDispute: '', payerDispute: '', from: '', to: '',
    };
}

const fieldClass = 'mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 disabled:bg-slate-100';
const draft = ref(emptyFilters());
const applied = ref(emptyFilters());
const filterError = ref('');
const rows = ref<DisputeRow[]>([]);
const page = ref<PageInfo>({hasNext: false, hasPrev: false});
const counts = ref<Partial<Record<DisputeStatus, number>> | null>(null);
const loading = ref(false);
const error = ref('');
const exportError = ref('');
const exporting = ref(false);
const fspOptions = ref<AuditFspOption[]>([]);
const selectedIds = ref(new Set<string>());
const notice = ref('');
const selected = ref<{row: DisputeRow; opening: DisputeCaseOpening; selection?: DisputeRow[]; skipped?: number} | null>(null);
const dialog = ref<HTMLDialogElement | null>(null);
let rowRequest = 0;
let countRequest = 0;
let active = false;

const fspId = computed(() => authStore.state.user?.fspId ?? null);
const view = computed(() => resolveDisputeView(fspId.value, route.query.view));
const tab = computed(() => view.value.tabs.find((item) => item.id === route.query.tab) ?? view.value.tabs[0]);
const statusOptions = computed(() => tab.value.statuses ?? Object.values(DISPUTE_STATUS));
const resolved = computed(() => tab.value.id === 'resolved');
const scopedSide = computed(() => resolved.value ? undefined : view.value.side);
const approval = computed(() => ['approval', 'cancel-approval'].includes(tab.value.id));
const pending = computed(() => pendingBadges.value[view.value.id]);
const subtitle = computed(() => ({
    'incoming-credit': 'Check missing credits, submit resolutions and follow refunds for your DFSP.',
    'outgoing-credit': 'Track counterparty resolutions and record refunds to your customers.',
    'outgoing-debit': 'Review debit failures reported for your DFSP.',
    hub: 'Review escalations and monitor DFSP progress.',
    all: 'Search transfers and follow each dispute through resolution.',
})[view.value.id]);
const showFlagFilters = computed(() => tab.value.id === 'resolved' || tab.value.id === 'all');
const fspNames = computed(() => new Map(fspOptions.value.map((fsp) => [fsp.value, fsp.description ?? fsp.label])));
const heading = computed(() => view.value.side && fspId.value
    ? `${participantName(fspId.value)} · ${view.value.title}` : view.value.title);
const timeFormat = computed(() => new Intl.DateTimeFormat(undefined, {
    timeZone: props.selectedTimeZone, dateStyle: 'medium', timeStyle: 'short',
}));
const canView = computed(() => authStore.hasPermission('audit.transactions.view'));
const has = (key: string) => authStore.hasPermission('dispute.' + key);
const toolbar = computed(() => {
    const key = view.value.id + '/' + tab.value.id;
    switch (key) {
        case 'incoming-credit/possible': return {action: 'submit-resolution', allowed: has('resolve.submit'), role: 'DFSP Maker'} as const;
        case 'incoming-credit/approval': return {action: 'approve', allowed: has('resolve.approve'), role: 'DFSP Checker'} as const;
        case 'outgoing-credit/cancel-debit': return {action: 'submit-debit-cancel', allowed: has('cancelDebit.submit'), role: 'DFSP Maker'} as const;
        case 'outgoing-credit/cancel-approval': return {action: 'approve', allowed: has('cancelDebit.approve'), role: 'DFSP Checker'} as const;
        default: return null;
    }
});
const exportRows = computed(() => selectedIds.value.size === 0
    ? rows.value
    : rows.value.filter((row) => selectedIds.value.has(row.correlationId)));

function participantName(id: string): string {
    return fspNames.value.get(id) ?? id;
}

function tabCount(item: DisputeTab): number | null {
    const available = counts.value;
    if (available == null) return null;
    return (item.statuses ?? Object.values(DISPUTE_STATUS)).reduce((sum, stage) => sum + (available[stage] ?? 0), 0);
}

function selectTab(item: DisputeTab) {
    void router.push({path: route.path, query: {...route.query, tab: item.id}});
}

function filtersQuery(allSides = resolved.value): URLSearchParams {
    const filters = applied.value;
    const query = new URLSearchParams();
    const values = {
        participantSide: allSides ? undefined : view.value.side,
        transferId: filters.transferId.trim(),
        payerFsp: !allSides && view.value.side === 'payer' ? undefined : filters.payerFsp,
        payeeFsp: !allSides && view.value.side === 'payee' ? undefined : filters.payeeFsp,
        disputeType: allSides ? filters.type : view.value.type ?? filters.type,
        disputeResolutionStatus: filters.status,
        disputeResolution: filters.resolution,
        payeeDispute: !allSides && view.value.type === 'Failed_Credit_Posting' ? 'true' : filters.payeeDispute,
        payerDispute: filters.payerDispute,
    };
    for (const [name, value] of Object.entries(values)) {
        if (value) query.set(name, value);
    }
    if (filters.from) query.set('transactionStartAtStart', `${filters.from}T00:00:00Z`);
    if (filters.to) {
        // The end date is inclusive in the UI and exclusive in the database query.
        const end = new Date(`${filters.to}T00:00:00Z`);
        end.setUTCDate(end.getUTCDate() + 1);
        query.set('transactionStartAtEnd', end.toISOString());
    }
    return query;
}

function listQuery() {
    const query = filtersQuery();
    if (tab.value.statuses) {
        query.set('statuses', tab.value.statuses.join(','));
    } else if (!query.has('disputeResolutionStatus')) {
        query.set('disputeResolutionStatus', 'all');
    }
    return query;
}

async function loadRows(direction: 'first' | 'next' | 'prev' = 'first') {
    const id = ++rowRequest;
    const query = listQuery();
    query.set('direction', direction);
    const cursor = direction === 'next' ? page.value.endCursor : direction === 'prev' ? page.value.startCursor : undefined;
    if (cursor) query.set('cursor', cursor);
    if (direction === 'first') {
        rows.value = [];
        page.value = {hasNext: false, hasPrev: false};
    }
    loading.value = true;
    selectedIds.value = new Set();
    error.value = '';
    exportError.value = '';
    try {
        const result = await apiClient.get<{records: DisputeRow[]; pageInfo: PageInfo}>(`/audit/disputes?${query}`);
        if (id === rowRequest) {
            rows.value = result.records;
            page.value = result.pageInfo;
        }
    } catch (failure) {
        if (id === rowRequest) {
            rows.value = [];
            page.value = {hasNext: false, hasPrev: false};
            error.value = failure instanceof Error ? failure.message : 'Disputes could not be loaded.';
        }
    } finally {
        if (id === rowRequest) loading.value = false;
    }
}

async function loadCounts() {
    const id = ++countRequest;
    counts.value = null;
    try {
        const fetchCounts = (allSides: boolean) => apiClient.get<Array<{status: DisputeStatus; count: number}>>(
            '/audit/disputes/status-counts?' + filtersQuery(allSides),
        );
        const [result, both] = await Promise.all([fetchCounts(false), view.value.side ? fetchCounts(true) : null]);
        if (id === countRequest) {
            counts.value = Object.fromEntries(result.map((entry) => [entry.status, entry.count]));
            if (both) counts.value![DISPUTE_STATUS.resolved] = both.find((entry) => entry.status === DISPUTE_STATUS.resolved)?.count ?? 0;
        }
    } catch {
        // Tab counts can refresh independently of the dispute rows.
    }
}

function refresh() {
    void loadRows();
    void loadCounts();
}

function filtersForTab(filters: QueueFilters): QueueFilters {
    return {
        ...filters,
        payerFsp: scopedSide.value === 'payer' ? '' : filters.payerFsp,
        payeeFsp: scopedSide.value === 'payee' ? '' : filters.payeeFsp,
        status: filters.status && statusOptions.value.includes(filters.status) ? filters.status : '',
        payeeDispute: showFlagFilters.value ? filters.payeeDispute : '',
        payerDispute: showFlagFilters.value ? filters.payerDispute : '',
    };
}

watch([() => view.value.id, () => tab.value.id], ([viewId], [previousViewId]) => {
    if (route.path !== '/views/disputes') return;
    notice.value = '';
    if (viewId !== previousViewId) {
        draft.value = emptyFilters();
        applied.value = emptyFilters();
        filterError.value = '';
        if (active) refresh();
        return;
    }
    draft.value = filtersForTab(draft.value);
    const previous = applied.value;
    applied.value = filtersForTab(previous);
    if (!active) return;
    if (applied.value.payerFsp !== previous.payerFsp || applied.value.payeeFsp !== previous.payeeFsp
        || applied.value.status !== previous.status || applied.value.payeeDispute !== previous.payeeDispute
        || applied.value.payerDispute !== previous.payerDispute) {
        refresh();
    } else {
        void loadRows();
    }
});

onActivated(() => {
    active = true;
    void refreshPendingBadges(fspId.value);
    refresh();
    if (fspOptions.value.length === 0) {
        void fetchAuditFspOptions().then((options) => { fspOptions.value = options; }).catch(() => {});
    }
});
onDeactivated(() => {
    active = false;
    dialog.value?.close();
});

function submitSearch() {
    notice.value = '';
    filterError.value = '';
    if (draft.value.from && draft.value.to && draft.value.from > draft.value.to) {
        filterError.value = 'The transfer end date must be on or after the start date.';
        return;
    }
    applied.value = {...draft.value};
    refresh();
}

function resetSearch() {
    draft.value = emptyFilters();
    submitSearch();
}

function rowAction(row: DisputeRow): {label: string; opening: DisputeCaseOpening} {
    if (row.disputeOwner?.role === 'Checker') return {label: 'Review', opening: 'review'};
    if (row.disputeOwner?.fspId === fspId.value) {
        switch (row.disputeResolutionStatus) {
            case DISPUTE_STATUS.escalated:
                if (authStore.hasPermission('audit.disputes.make')) return {label: 'Review and assign', opening: 'assign'};
                break;
            case DISPUTE_STATUS.pendingResolution:
                if (has('resolve.submit')) return {label: 'Resolve dispute', opening: 'submit-resolution'};
                break;
            case DISPUTE_STATUS.pendingDebitCancel:
                if (has('cancelDebit.submit')) return {label: 'Record debit cancellation', opening: 'submit-debit-cancel'};
                break;
        }
    }
    return {label: 'View', opening: 'details'};
}

async function openCase(row: DisputeRow, opening: DisputeCaseOpening) {
    selected.value = {row, opening};
    await nextTick();
    dialog.value?.showModal();
}

function selectVisible(checked: boolean) {
    selectedIds.value = new Set(checked ? rows.value.map((row) => row.correlationId) : []);
}

function selectRow(id: string, checked: boolean) {
    if (checked) selectedIds.value.add(id);
    else selectedIds.value.delete(id);
}

function statusLabel(row: DisputeRow) {
    const status = row.disputeResolutionStatus;
    if (view.value.id === 'all' || (view.value.id === 'hub' && !approval.value)) return status;
    if (status === DISPUTE_STATUS.pendingResolution && view.value.id === 'outgoing-credit') return 'Awaiting Payee DFSP Maker';
    if (status === DISPUTE_STATUS.resolutionApproval) return 'Awaiting Payee DFSP Checker';
    if (status === DISPUTE_STATUS.pendingDebitCancel && view.value.id === 'incoming-credit') return 'Awaiting Payer DFSP Maker';
    if (status === DISPUTE_STATUS.debitCancelApproval) return 'Awaiting Payer DFSP Checker';
    return status;
}

const modalTitle = computed(() => {
    const opening = selected.value?.opening;
    if (opening === 'history') return 'Change log';
    if (opening === 'comments') return 'Comments';
    if (opening === 'review') return 'Review submission';
    if (opening === 'approve') return 'Approve or reject';
    if (opening && opening !== 'details') return DISPUTE_ACTION_LABELS[opening];
    return 'Dispute details';
});

async function openSelection() {
    const current = toolbar.value;
    if (!current?.allowed || !selectedIds.value.size) return;
    const selection = exportRows.value.filter((row) => current.action !== 'approve' || !row.submittedByMe);
    const skipped = exportRows.value.length - selection.length;
    if (!selection.length) {
        error.value = 'You cannot approve your own submissions';
        return;
    }
    selected.value = {row: selection[0], opening: current.action, selection, skipped};
    await nextTick();
    dialog.value?.showModal();
}

function changed(_: unknown, message?: string) {
    if (selected.value?.opening !== 'comments') dialog.value?.close();
    notice.value = message ?? '';
    refresh();
    void refreshPendingBadges(fspId.value);
}

async function exportList() {
    exporting.value = true;
    exportError.value = '';
    try {
        const response = await apiClient.download('/audit/disputes/export/list?' + listQuery(), {
            transferIds: selectedIds.value.size ? [...selectedIds.value] : undefined,
            timeZone: props.selectedTimeZone,
        });
        saveDisputeFile(await response.blob(), 'Disputes-' + view.value.id + '-' + tab.value.id + '.xlsx');
    } catch (failure) {
        exportError.value = failure instanceof Error ? failure.message : 'Could not export disputes.';
    } finally {
        exporting.value = false;
    }
}
</script>

<template>
    <div class="mx-auto max-w-[96rem] space-y-5 pt-4">
        <header>
            <p class="mb-1 text-xs font-semibold uppercase tracking-widest text-accent">Dispute management</p>
            <div class="flex flex-wrap items-center gap-3">
                <h1 class="font-display text-2xl font-semibold text-ink">{{ heading }}</h1>
                <span v-if="pending != null" class="rounded-full bg-orange-100 px-2.5 py-1 text-xs font-semibold text-orange-900">{{ pending }} pending</span>
            </div>
            <p class="mt-1 text-sm text-slate-600">{{ subtitle }}</p>
        </header>

        <nav aria-label="Dispute queues" class="flex flex-wrap gap-1 border-b border-slate-200">
            <button
                v-for="item in view.tabs"
                :key="item.id"
                type="button"
                :aria-pressed="tab.id === item.id"
                class="-mb-px inline-flex max-w-full items-center gap-2 border-b-2 px-3 py-2.5 text-left text-sm font-semibold transition"
                :class="tab.id === item.id
                    ? 'border-accentWarm bg-orange-50 text-orange-900'
                    : 'border-transparent text-slate-600 hover:bg-white hover:text-ink'"
                @click="selectTab(item)"
            >
                {{ item.label }}
                <span v-if="tabCount(item) !== null" class="rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-slate-700">
                    {{ tabCount(item)?.toLocaleString() }}
                </span>
            </button>
        </nav>

        <details open class="rounded-xl border border-slate-200 bg-white">
            <summary class="cursor-pointer px-4 py-3 text-sm font-semibold text-ink">Search criteria</summary>
            <form class="grid gap-3 border-t border-slate-100 p-4 sm:grid-cols-2 xl:grid-cols-4" @submit.prevent="submitSearch">
                <label class="text-sm font-medium text-ink">
                    Payer DFSP
                    <select v-model="draft.payerFsp" :class="fieldClass" :disabled="scopedSide === 'payer'">
                        <option value="">{{ scopedSide === 'payer' && fspId ? participantName(fspId) : 'Any payer' }}</option>
                        <option v-for="option in fspOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                </label>
                <label class="text-sm font-medium text-ink">
                    Payee DFSP
                    <select v-model="draft.payeeFsp" :class="fieldClass" :disabled="scopedSide === 'payee'">
                        <option value="">{{ scopedSide === 'payee' && fspId ? participantName(fspId) : 'Any payee' }}</option>
                        <option v-for="option in fspOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
                    </select>
                </label>
                <label class="text-sm font-medium text-ink">
                    Transfer ID
                    <input v-model="draft.transferId" type="search" maxlength="128" :class="fieldClass">
                </label>
                <label v-if="view.type == null" class="text-sm font-medium text-ink">
                    Dispute type
                    <select v-model="draft.type" :class="fieldClass">
                        <option value="">Any type</option>
                        <option v-for="option in DISPUTE_TYPES" :key="option" :value="option">{{ disputeLabel(option) }}</option>
                    </select>
                </label>
                <label v-if="statusOptions.length > 1" class="text-sm font-medium text-ink">
                    Resolution status
                    <select v-model="draft.status" :class="fieldClass">
                        <option value="">Any status in this tab</option>
                        <option v-for="option in statusOptions" :key="option" :value="option">{{ option }}</option>
                    </select>
                </label>
                <label class="text-sm font-medium text-ink">
                    Resolution
                    <select v-model="draft.resolution" :class="fieldClass">
                        <option value="">Any resolution</option>
                        <option v-for="option in DISPUTE_RESOLUTIONS" :key="option" :value="option">{{ disputeLabel(option) }}</option>
                    </select>
                </label>
                <label class="text-sm font-medium text-ink">
                    Transfer date from (UTC)
                    <input v-model="draft.from" type="date" :class="fieldClass">
                </label>
                <label class="text-sm font-medium text-ink">
                    Transfer date to (UTC)
                    <input v-model="draft.to" type="date" :class="fieldClass">
                </label>
                <template v-if="showFlagFilters">
                    <label class="text-sm font-medium text-ink">
                        Payee Dispute
                        <select v-model="draft.payeeDispute" :class="fieldClass">
                            <option value="">Any</option>
                            <option value="true">Yes</option>
                            <option value="false">No</option>
                        </select>
                    </label>
                    <label class="text-sm font-medium text-ink">
                        Payer Dispute
                        <select v-model="draft.payerDispute" :class="fieldClass">
                            <option value="">Any</option>
                            <option value="true">Yes</option>
                            <option value="false">No</option>
                        </select>
                    </label>
                </template>
                <div class="col-span-full flex flex-wrap items-center justify-end gap-2">
                    <p v-if="filterError" role="alert" class="mr-auto text-sm text-rose-700">{{ filterError }}</p>
                    <button type="button" class="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-ink" @click="resetSearch">
                        Reset
                    </button>
                    <button type="submit" class="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white">Search</button>
                </div>
            </form>
        </details>

        <section class="overflow-hidden rounded-xl border border-slate-200 bg-white" :aria-label="tab.label">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
                <p class="text-sm text-slate-600" role="status">
                    {{ loading ? 'Loading disputes…' : selectedIds.size > 0 ? `${selectedIds.size} selected` : `${rows.length} shown` }}
                </p>
                <div class="flex flex-wrap items-center gap-2">
                    <p v-if="toolbar && !toolbar.allowed" class="text-sm text-slate-600">View only. Action is done by the {{ toolbar.role }}.</p>
                    <button v-if="toolbar?.allowed" type="button" :disabled="!selectedIds.size || loading"
                        class="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" @click="openSelection">
                        {{ toolbar.action === 'approve' ? 'Approve or reject' : DISPUTE_ACTION_LABELS[toolbar.action] }}
                    </button>
                    <button
                        type="button"
                        class="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-ink hover:bg-slate-50 disabled:opacity-50"
                        :disabled="loading || exporting || rows.length === 0"
                        @click="exportList"
                    >
                        {{ selectedIds.size ? 'Export selected' : 'Export' }} (.xlsx)
                    </button>
                </div>
            </div>
            <p v-if="notice" class="bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{{ notice }}</p>
            <p v-if="error || exportError" role="alert" class="border-b border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {{ error || exportError }}
            </p>
            <div class="relative overflow-x-auto" :aria-busy="loading">
                <table class="w-full min-w-[65rem] border-collapse text-left text-sm">
                    <thead class="bg-slate-50 text-xs font-semibold text-slate-600">
                        <tr>
                            <th scope="col" class="py-3 pl-4 pr-2">
                                <input
                                    type="checkbox"
                                    aria-label="Select all visible disputes"
                                    class="h-4 w-4 accent-accent"
                                    :checked="rows.length > 0 && selectedIds.size === rows.length"
                                    :disabled="loading || rows.length === 0"
                                    @change="selectVisible(($event.target as HTMLInputElement).checked)"
                                >
                            </th>
                            <th scope="col" class="min-w-[14rem] px-3 py-3">Transfer ID</th>
                            <th scope="col" class="px-3 py-3">Payer DFSP</th>
                            <th scope="col" class="px-3 py-3">Payee DFSP</th>
                            <th scope="col" class="px-3 py-3">Amount</th>
                            <th v-if="view.id === 'hub' || view.id === 'all' || resolved">Dispute type</th>
                            <th v-if="!approval && !resolved">Source</th>
                            <th>{{ resolved ? 'Initiated Timestamp' : 'Transfer time' }}</th>
                            <th v-if="approval">Submitted by</th>
                            <th>{{ approval ? 'Resolution requested' : 'Resolution' }}</th>
                            <th>Resolution status</th>
                            <th v-if="!resolved">Task Owner</th>
                            <template v-if="resolved"><th>Resolved at</th><th>Resolved by</th></template>
                            <th v-if="!resolved && (approval || !toolbar)" scope="col">Review</th>
                            <th>Comments</th>
                            <th>Change log</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                        <tr v-if="!loading && !rows.length">
                            <td colspan="20" class="p-8 text-center text-slate-600">{{ resolved ? 'No resolved disputes found.' : 'No transactions match your filters.' }}</td>
                        </tr>
                        <tr v-for="row in rows" :key="row.correlationId" :class="selectedIds.has(row.correlationId) ? 'bg-sky-50' : 'hover:bg-slate-50'">
                            <td>
                                <input type="checkbox" class="h-4 w-4 accent-accent"
                                    :aria-label="'Select dispute ' + row.correlationId" :checked="selectedIds.has(row.correlationId)" :disabled="loading"
                                    @change="selectRow(row.correlationId, ($event.target as HTMLInputElement).checked)">
                            </td>
                            <td>
                                <RouterLink v-if="canView" class="break-all font-mono text-xs font-semibold text-accent hover:underline"
                                    :to="{path: '/views/transactions', query: {transferId: row.correlationId, details: '1'}}">{{ row.correlationId }}</RouterLink>
                                <span v-else class="break-all font-mono text-xs">{{ row.correlationId }}</span>
                                <p v-if="row.lastRejection" class="mt-1 break-words text-xs text-rose-700">Last rejection · {{ row.lastRejection }}</p>
                            </td>
                            <td>{{ participantName(row.payerFsp) }}</td>
                            <td>{{ participantName(row.payeeFsp) }}</td>
                            <td class="whitespace-nowrap tabular-nums">{{ row.transferAmount?.toLocaleString(undefined, {maximumFractionDigits: 4}) }} {{ row.transferCurrency }}</td>
                            <td v-if="view.id === 'hub' || view.id === 'all' || resolved">{{ disputeLabel(row.disputeType) }}</td>
                            <td v-if="!approval && !resolved">{{ row.reportedBy ? 'Reported by ' + participantName(row.reportedBy) : 'Possible dispute' }}</td>
                            <td class="text-xs">{{ timeFormat.format(new Date(row.transactionStartAt)) }}</td>
                            <td v-if="approval" class="break-all">
                                {{ authorName(row.submittedBy, participantName) }}
                                <p v-if="row.submittedByMe" class="text-xs font-semibold text-amber-800">You submitted this</p>
                            </td>
                            <td>{{ disputeLabel(row.disputeResolution) }}</td>
                            <td><span class="inline-block rounded-md border px-2 py-1 text-xs font-semibold" :class="disputeBadge(row.disputeResolutionStatus)">{{ statusLabel(row) }}</span></td>
                            <td v-if="!resolved">{{ row.disputeOwner?.fspId ? participantName(row.disputeOwner.fspId) : row.disputeOwner ? 'Hub Operator' : '—' }}</td>
                            <template v-if="resolved">
                                <td>{{ row.disputeResolvedAt ? timeFormat.format(new Date(row.disputeResolvedAt)) : '—' }}</td>
                                <td class="break-all">{{ authorName(row.resolvedBy, participantName) }}</td>
                            </template>
                            <td v-if="!resolved && (approval || !toolbar)">
                                <button type="button" :aria-label="rowAction(row).label + ' ' + row.correlationId" @click="openCase(row, rowAction(row).opening)">
                                    {{ rowAction(row).label }}
                                </button>
                            </td>
                            <td>
                                <button type="button" :aria-label="'Comments (' + row.commentCount + ')'" class="inline-flex items-center gap-1.5" @click="openCase(row, 'comments')">
                                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16v13H9l-5 4z"/></svg>
                                    {{ row.commentCount }}
                                </button>
                            </td>
                            <td><button type="button" @click="openCase(row, 'history')">Change log ({{ row.historyCount }})</button></td>
                        </tr>
                    </tbody>
                </table>
            </div>
            <nav aria-label="Disputes pagination" class="flex justify-end gap-2 border-t border-slate-200 px-4 py-3">
                <button type="button" class="rounded-lg border border-slate-200 px-3 py-1.5 text-sm disabled:opacity-50" :disabled="loading || !page.hasPrev" @click="loadRows('prev')">
                    Previous
                </button>
                <button type="button" class="rounded-lg border border-slate-200 px-3 py-1.5 text-sm disabled:opacity-50" :disabled="loading || !page.hasNext" @click="loadRows('next')">
                    Next
                </button>
            </nav>
        </section>

        <dialog ref="dialog" aria-labelledby="dispute-detail-title" class="max-h-[85vh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-2xl bg-slate-50 p-4 shadow-soft backdrop:bg-slate-950/50" @close="selected = null">
            <div v-if="selected" class="space-y-4">
                <header class="flex items-start justify-between gap-4">
                    <div>
                        <h2 id="dispute-detail-title" class="font-display text-lg font-semibold text-ink">{{ modalTitle }}</h2>
                        <p v-if="!selected.selection" class="mt-1 break-all font-mono text-xs text-slate-600">{{ selected.row.correlationId }}</p>
                    </div>
                    <button type="button" class="rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-200" @click="dialog?.close()">
                        Close
                    </button>
                </header>
                <DisputeCasePanel
                    :transfer-id="selected.row.correlationId"
                    :time-zone="selectedTimeZone"
                    :opening="selected.opening"
                    :participant-name="participantName"
                    :selection="selected.selection"
                    :skipped="selected.skipped"
                    @cancel="dialog?.close()"
                    @changed="changed"
                />
            </div>
        </dialog>
    </div>
</template>

<style scoped>
th, td { @apply px-3 py-3; }
th { @apply whitespace-nowrap; }
td { @apply min-w-24 text-slate-700; }
td:first-child { @apply min-w-0; }
td button { @apply whitespace-nowrap text-xs font-semibold text-accent hover:underline; }
</style>
