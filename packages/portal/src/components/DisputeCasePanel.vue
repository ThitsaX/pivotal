<!-- SPDX-License-Identifier: Apache-2.0 -->
<script setup lang="ts">
import {computed, ref, watch} from 'vue';
import {ApiError, apiClient} from '../api/client';
import {
    DISPUTE_ACTION_LABELS, disputeBadge, disputeLabel, ownerLabel,
    type DisputeAction, type DisputeCase, type DisputeCaseOpening, type DisputeResolution, type DisputeType, type DisputeSelection,
} from '../modules/audit/disputes';
import DisputeThread from './DisputeThread.vue';
import DisputeEventEntry from './DisputeEventEntry.vue';

const props = defineProps<{
    transferId: string; timeZone: string; opening?: DisputeCaseOpening;
    participantName: (id: string) => string; selection?: DisputeSelection[]; skipped?: number;
}>();
const emit = defineEmits<{changed: [record: DisputeCase | null, notice?: string]; cancel: []}>();
const caseData = ref<DisputeCase | null>(null);
const loadError = ref('');
const formError = ref('');
const message = ref('');
const saving = ref(false);
const action = ref<DisputeAction | null>(null);
const reviewOpen = ref(false);
const logDialog = ref<HTMLDialogElement | null>(null);
const errors = ref<Record<string, string>>({});
const isHistory = computed(() => props.opening === 'history');
const isComments = computed(() => props.opening === 'comments');
const isDecision = computed(() => action.value === 'approve' || action.value === 'reject');
const evidence = ref<File[]>([]);
const previews = ref<string[]>([]);
watch(evidence, (files, _, onCleanup) => {
    const urls = files.filter((file) => file.type.startsWith('image/')).map((file) => URL.createObjectURL(file));
    previews.value = urls;
    onCleanup(() => urls.forEach((url) => URL.revokeObjectURL(url)));
});
const type = ref<DisputeType | ''>('');
const resolution = ref<DisputeResolution | ''>('');
const note = ref('');
let loadId = 0;

const endpoint = computed(() => `/audit/disputes/${encodeURIComponent(props.transferId)}`);
const canReview = computed(() => caseData.value?.actions.includes('approve') ?? false);
const primaryActions = computed(() => caseData.value?.actions.filter((item) => !['approve', 'reject', 'comment'].includes(item)) ?? []);
const latestSubmission = computed(() => caseData.value?.owner?.role === 'Checker'
    ? caseData.value.history.find((event) => event.action.startsWith('submit-'))
    : undefined);
const choosesType = computed(() => action.value === 'report' || action.value === 'assign');
const requiresEvidence = computed(() => choosesType.value || (action.value?.startsWith('submit-') ?? false));
const requiresImage = computed(() => action.value === 'submit-debit-cancel');
const totals = computed(() => {
    const values = new Map<string, number>();
    for (const row of props.selection ?? []) {
        const currency = row.transferCurrency ?? '';
        values.set(currency, (values.get(currency) ?? 0) + Number(row.transferAmount ?? 0));
    }
    return values;
});
const submitLabel = computed(() => {
    if (saving.value) return 'Saving…';
    if (action.value === 'report') return 'Send to Hub Operator';
    if (action.value === 'comment') return 'Post comment';
    if (action.value?.startsWith('submit-')) return 'Submit for checker approval';
    return action.value ? DISPUTE_ACTION_LABELS[action.value] : '';
});
const waitSeconds = ref(0);
watch(() => action.value === 'report' ? caseData.value?.availableAt : null, (availableAt, _, onCleanup) => {
    const deadline = availableAt ? Date.parse(availableAt) : 0;
    const remaining = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    waitSeconds.value = remaining();
    if (!waitSeconds.value) return;
    const timer = window.setInterval(() => {
        waitSeconds.value = remaining();
        if (!waitSeconds.value) window.clearInterval(timer);
    }, 1000);
    onCleanup(() => window.clearInterval(timer));
});

async function loadCase(openInitial = false) {
    const requestId = ++loadId;
    loadError.value = '';
    try {
        const record = await apiClient.get<DisputeCase>(endpoint.value);
        if (requestId === loadId) {
            caseData.value = record;
            if (openInitial) {
                const opening = props.opening;
                reviewOpen.value = opening === 'review' && latestSubmission.value != null;
                if (props.selection && (!record.actions.includes(opening as DisputeAction) || record.version !== props.selection[0].version)) {
                    loadError.value = 'This selection has changed. Close the dialog and search again.';
                    return;
                }
                if (opening === 'comments' && record.actions.includes('comment')) {
                    openForm('comment');
                } else if (opening && opening in DISPUTE_ACTION_LABELS && record.actions.includes(opening as DisputeAction)) {
                    openForm(opening as DisputeAction);
                }
            }
        }
    } catch (error) {
        if (requestId === loadId) {
            loadError.value = error instanceof Error ? error.message : 'Could not load the dispute.';
        }
    }
}

watch(() => props.transferId, () => {
    caseData.value = null;
    action.value = null;
    reviewOpen.value = false;
    errors.value = {};
    message.value = '';
    void loadCase(true);
}, {immediate: true});

function openForm(next: DisputeAction) {
    const record = caseData.value;
    if (record == null) return;
    action.value = next;
    const reportedType = record.type ?? record.history.find((event) => event.action === 'report')?.type;
    type.value = record.types.length === 1 ? record.types[0] : '';
    if (choosesType.value && reportedType && record.types.includes(reportedType)) {
        type.value = reportedType;
    }
    resolution.value = record.resolutions.length === 1 ? record.resolutions[0] : '';
    note.value = '';
    evidence.value = [];
    errors.value = {};
    formError.value = '';
    message.value = '';
}

function selectEvidence(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    const limit = action.value === 'comment' ? 1 : 5;
    const allowed = requiresImage.value ? ['image/png', 'image/jpeg'] : ['image/png', 'image/jpeg', 'application/pdf'];
    let reason = '';
    if (files.length > limit) reason = 'Select at most ' + limit + ' file(s).';
    else if (files.some((file) => !file.size || file.size > 5 * 1024 * 1024)) reason = 'Files must be non-empty and at most 5 MB.';
    else if (files.some((file) => !allowed.includes(file.type))) reason = requiresImage.value
        ? 'Only PNG and JPG images can be attached.' : 'Only PNG, JPG or PDF files can be attached.';
    errors.value.files = reason;
    if (reason) input.value = '';
    evidence.value = reason ? [] : files;
}

function cancel() {
    if (props.selection) emit('cancel');
    else {
        action.value = null;
        formError.value = '';
        evidence.value = [];
    }
}

async function save(current = action.value) {
    const record = caseData.value;
    if (saving.value || waitSeconds.value > 0 || record == null || current == null) return;
    formError.value = '';
    const issues: Record<string, string> = {};
    if (current !== 'approve' && !note.value.trim()) {
        issues.note = current === 'reject' ? 'Add a reason before rejecting.' :
            current === 'comment' ? 'Write a comment before posting.' : 'Please add a note.';
    }
    if (choosesType.value && !type.value) issues.type = 'Choose a dispute type.';
    if (current === 'submit-resolution' && !resolution.value) issues.resolution = 'Please choose a resolution.';
    if (requiresEvidence.value && !evidence.value.length) issues.files = 'Please attach at least one evidence file.';
    errors.value = issues;
    if (Object.keys(issues).length) return;
    const url = endpoint.value;
    const body = new FormData();
    body.set('action', current);
    body.set('version', String(record.version));
    body.set('note', note.value);
    if (choosesType.value) body.set('type', type.value);
    if (current === 'submit-resolution') body.set('resolution', resolution.value);
    for (const file of evidence.value) body.append('evidence', file);

    saving.value = true;
    try {
        if (props.selection) {
            body.set('selection', JSON.stringify(props.selection.map(({correlationId, version}) => ({transferId: correlationId, version}))));
            const result = await apiClient.post<{updated: number; skipped: number}>('/audit/disputes/batch/actions', body);
            const label = current === 'approve' ? 'approved' : current === 'reject' ? 'returned to maker'
                : 'sent for checker review';
            const skipped = result.skipped + (props.skipped ?? 0);
            emit('changed', null, result.updated + ' transaction(s) ' + label + (skipped ? ' (' + skipped + ' skipped, self-submitted)' : ''));
            return;
        }
        await apiClient.post(url, body);
        if (endpoint.value === url) {
            action.value = null;
            evidence.value = [];
            note.value = '';
            reviewOpen.value = false;
            await loadCase();
            if (isComments.value && caseData.value?.actions.includes('comment')) openForm('comment');
            message.value = current === 'comment' ? 'Comment added.' : 'Dispute updated.';
        }
        emit('changed', endpoint.value === url ? caseData.value : null);
    } catch (error) {
        if (endpoint.value !== url) return;
        if (error instanceof ApiError && error.status === 409 && error.code !== 'DISPUTE_RETRY_IN_PROGRESS') {
            action.value = null;
            if (props.selection) {
                loadError.value = 'This selection has changed. Close the dialog and search again.';
                return;
            }
            await loadCase();
        }
        formError.value = error instanceof Error ? error.message : 'Could not save the dispute action.';
    } finally {
        saving.value = false;
    }
}
</script>

<template>
    <section v-if="loadError || caseData" class="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <p v-if="loadError" role="alert" class="text-sm text-rose-700">{{ loadError }}</p>
        <template v-else-if="caseData">
            <DisputeThread v-if="isHistory || isComments" :record="caseData" :time-zone="timeZone" :participant-name="participantName" :comments="isComments" />
            <template v-else-if="selection">
                <p class="text-sm text-slate-600">
                    {{ selection.length }} transaction(s) selected
                    <span v-if="skipped">({{ skipped }} skipped, self-submitted)</span>
                </p>
                <div class="flex max-h-32 flex-wrap gap-1 overflow-auto">
                    <span v-for="row in selection" :key="row.correlationId" class="break-all rounded bg-slate-100 px-2 py-1 font-mono text-xs">{{ row.correlationId }}</span>
                </div>
                <dl v-if="action === 'submit-debit-cancel'" class="space-y-1 text-sm">
                    <div v-for="[label, value] in totals" :key="label" class="flex justify-between gap-4">
                        <dt>{{ label }}</dt><dd class="font-semibold tabular-nums">{{ value.toLocaleString(undefined, {maximumFractionDigits: 4}) }}</dd>
                    </div>
                </dl>
            </template>
            <template v-else>
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h4 class="font-semibold text-ink">{{ caseData.type ? disputeLabel(caseData.type) : 'Dispute resolution' }}</h4>
                    <button v-if="caseData.status" type="button" class="text-sm font-semibold text-accent" @click="logDialog?.showModal()">View change log</button>
                </div>
                <dialog ref="logDialog" aria-label="Change log" class="max-h-[85vh] w-[92vw] max-w-2xl space-y-3 overflow-y-auto rounded-xl p-4 backdrop:bg-slate-950/50" @keydown.esc.stop>
                    <header class="flex justify-between font-semibold">
                        Change log
                        <button type="button" @click="logDialog?.close()">Close</button>
                    </header>
                    <p class="break-all font-mono text-xs">{{ transferId }}</p>
                    <DisputeThread :record="caseData" :time-zone="timeZone" :participant-name="participantName" />
                </dialog>
                <dl class="grid gap-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-600 sm:grid-cols-2">
                    <div><dt>Payee Dispute</dt><dd>{{ caseData.payeeDispute ? 'True' : 'False' }}</dd></div>
                    <div><dt>Payer Dispute</dt><dd>{{ caseData.payerDispute ? 'True' : 'False' }}</dd></div>
                    <div><dt>Dispute Resolution Status</dt><dd>
                        <span v-if="caseData.status" class="inline-block rounded-md border px-2 py-1" :class="disputeBadge(caseData.status)">{{ caseData.status }}</span>
                        <template v-else>—</template>
                    </dd></div>
                    <div><dt>Dispute Resolution</dt><dd>{{ disputeLabel(caseData.resolution) }}</dd></div>
                    <div v-if="caseData.owner"><dt>Awaiting action</dt><dd>{{ ownerLabel(caseData.owner, caseData.status, participantName) }}</dd></div>
                    <template v-if="reviewOpen">
                        <div><dt>Amount</dt><dd>{{ caseData.transferAmount?.toLocaleString() }} {{ caseData.transferCurrency }}</dd></div>
                        <div><dt>Payer DFSP</dt><dd>{{ participantName(caseData.payerFsp) }}</dd></div>
                        <div><dt>Payee DFSP</dt><dd>{{ participantName(caseData.payeeFsp) }}</dd></div>
                    </template>
                </dl>
                <div v-if="!action && !reviewOpen" class="flex flex-wrap gap-2">
                    <button v-for="item in primaryActions" :key="item" type="button" class="primary" @click="openForm(item)">{{ DISPUTE_ACTION_LABELS[item] }}</button>
                    <button v-if="latestSubmission" type="button" class="primary" @click="reviewOpen = true">Review submission</button>
                    <button v-if="caseData.actions.includes('comment')" type="button" class="secondary" @click="openForm('comment')">Add comment</button>
                </div>
                <div v-if="reviewOpen && latestSubmission" class="space-y-3 text-sm">
                    <h5 class="font-semibold">Submitted by</h5>
                    <DisputeEventEntry :event="latestSubmission" :transfer="caseData" :time-zone="timeZone" :participant-name="participantName" />
                    <p v-if="caseData.selfReview" class="text-amber-800">You submitted this dispute resolution. Another checker must approve or reject it.</p>
                    <p v-else-if="!canReview">View only. Switch to Checker to approve or reject.</p>
                    <button v-else-if="!action" type="button" class="primary" @click="openForm('approve')">Approve or reject</button>
                    <h5 class="font-semibold">Comments</h5>
                    <DisputeThread :record="caseData" :time-zone="timeZone" :participant-name="participantName" comments />
                </div>
            </template>

            <form v-if="action && !isHistory" :key="action + caseData.comments.length" class="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-ink" novalidate @submit.prevent="save()">
                <h5 class="font-semibold">{{ isDecision ? 'Approve or reject' : DISPUTE_ACTION_LABELS[action] }}</h5>
                <p v-if="waitSeconds > 0" class="text-amber-900">
                    You can send this dispute five minutes after the transfer finishes.
                    <strong class="tabular-nums">{{ Math.floor(waitSeconds / 60) }}:{{ String(waitSeconds % 60).padStart(2, '0') }} remaining</strong>
                </p>
                <label v-if="choosesType">Dispute type
                    <select v-model="type" required>
                        <option disabled value="">Choose a type</option>
                        <option v-for="option in caseData.types" :key="option" :value="option">{{ disputeLabel(option) }}</option>
                    </select>
                    <span v-if="action === 'assign' && type" class="text-xs text-slate-600">Assign to {{ type === 'Failed_Debit_Operation' ? caseData.payerFsp : caseData.payeeFsp }}</span>
                    <small role="alert">{{ errors.type }}</small>
                </label>
                <fieldset v-if="action === 'submit-resolution'" class="space-y-2">
                    <legend class="mb-2">Check the posting in your CBS and choose a resolution.</legend>
                    <label v-for="option in caseData.resolutions" :key="option">
                        <input v-model="resolution" type="radio" name="resolution" :value="option" required class="mr-1 accent-accent">
                        {{ disputeLabel(option) }}
                    </label>
                    <small role="alert">{{ errors.resolution }}</small>
                </fieldset>
                <p v-if="action === 'submit-debit-cancel'">Refund the end user in your CBS, then attach the proof.</p>
                <label>{{ isDecision ? 'Comment (required to reject)' : action === 'comment' ? 'Add comment' : 'Note' }}
                    <textarea v-model="note" :required="!isDecision" rows="3" maxlength="500"
                        :placeholder="action === 'comment' ? 'Write a comment for the audit trail.' : isDecision ? 'Add a comment. A reason is needed to reject.' : 'Include the CBS reference if available.'" />
                    <small role="alert">{{ errors.note }}</small>
                </label>
                <label v-if="requiresEvidence || action === 'comment'">
                    {{ action === 'comment' ? 'Attach an evidence file (optional)' : requiresImage ? 'Proof images' : 'Evidence' }}
                    <input type="file" :multiple="action !== 'comment'" :required="requiresEvidence"
                        :accept="requiresImage ? '.jpg,.jpeg,.png' : '.jpg,.jpeg,.png,.pdf'" @change="selectEvidence">
                    <span class="text-xs text-slate-600">{{ requiresImage ? 'PNG or JPG' : 'PNG, JPG or PDF' }} · {{ action === 'comment' ? 'One file' : 'Up to five files' }} · 5 MB each</span>
                    <small role="alert">{{ errors.files }}</small>
                </label>
                <div v-if="previews.length" class="flex flex-wrap gap-2">
                    <img v-for="url in previews" :key="url" :src="url" class="max-h-40 rounded border" alt="Selected evidence">
                </div>
                <div class="flex flex-wrap gap-2">
                    <button v-if="!isComments" type="button" class="secondary" :disabled="saving" @click="cancel">Cancel</button>
                    <button v-if="isDecision" type="button" class="secondary text-rose-700" :disabled="saving" @click="save('reject')">Reject</button>
                    <button type="submit" class="primary" :disabled="saving || waitSeconds > 0">{{ isDecision ? 'Approve' : submitLabel }}</button>
                </div>
            </form>
            <p v-if="formError" role="alert" class="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{{ formError }}</p>
            <p v-if="message" role="status" class="text-sm font-medium text-emerald-700">{{ message }}</p>
        </template>
    </section>
</template>

<style scoped>
.primary { @apply rounded-lg bg-accent px-3 py-2 text-sm font-semibold text-white disabled:opacity-50; }
.secondary { @apply rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50; }
dd { @apply mt-1 text-sm font-semibold text-ink; }
label { @apply block font-medium; }
textarea, select, input:not([type="radio"]) { @apply mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2; }
small { @apply block text-xs text-rose-700; }
</style>
