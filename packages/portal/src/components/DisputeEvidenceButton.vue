<!-- SPDX-License-Identifier: Apache-2.0 -->
<script setup lang="ts">
import {computed, onUnmounted, ref} from 'vue';
import {apiClient} from '../api/client';
import {saveDisputeFile, type DisputeEvidence} from '../modules/audit/disputes';

const props = defineProps<{transferId: string; file: DisputeEvidence}>();
const imageFormats: Record<string, string> = {
    'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/gif': 'GIF', 'image/webp': 'WebP',
};
const format = computed(() => imageFormats[props.file.contentType]);
const pdf = computed(() => props.file.contentType === 'application/pdf');
const dialog = ref<HTMLDialogElement | null>(null);
const imageUrl = ref('');
const loading = ref(false);
const error = ref('');

function clearPreview() {
    if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
    imageUrl.value = '';
    error.value = '';
}

onUnmounted(clearPreview);

async function openEvidence(download = false) {
    const {transferId, file} = props;
    loading.value = true;
    error.value = '';
    const tab = !download && pdf.value ? window.open('about:blank', '_blank') : null;
    if (tab) tab.opener = null;
    if (!download) dialog.value?.showModal();
    try {
        const response = await apiClient.download(`/audit/disputes/${encodeURIComponent(transferId)}/evidence/${file.id}`);
        const blob = await response.blob();
        if (!download && pdf.value) {
            if (!tab || tab.closed) throw new Error('Allow pop-ups to open the PDF, or use Download.');
            const url = URL.createObjectURL(blob);
            tab.location.replace(url);
            window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } else if (download || !format.value) {
            saveDisputeFile(blob, file.name);
        } else if (dialog.value?.open) {
            imageUrl.value = URL.createObjectURL(blob);
        }
    } catch (failure) {
        tab?.close();
        error.value = failure instanceof Error ? failure.message : 'Could not open the attachment.';
    } finally {
        loading.value = false;
    }
}
</script>

<template>
    <button
        type="button"
        class="max-w-full break-all rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-accent hover:bg-slate-50 disabled:opacity-50"
        :title="file.name"
        :disabled="loading"
        :aria-haspopup="format ? 'dialog' : undefined"
        @click="openEvidence()"
    >
        {{ format ? `Open ${format}` : pdf ? 'Open PDF' : `Download ${file.name}` }}
    </button>
    <span class="ml-2 break-all text-xs text-slate-600">{{ file.name }}</span>
    <button v-if="pdf || format" type="button" :disabled="loading" class="ml-2 text-xs text-accent underline" @click="openEvidence(true)">Download</button>
    <dialog
        v-if="format"
        ref="dialog"
        :aria-label="file.name"
        class="max-h-[90vh] max-w-[92vw] rounded-xl bg-white p-4 shadow-soft backdrop:bg-slate-950/60"
        @keydown.esc.stop
        @close="clearPreview"
    >
        <header class="mb-3 flex items-center justify-between gap-4 text-sm font-semibold text-ink">
            <span class="break-all">{{ file.name }}</span>
            <button type="button" class="rounded-lg px-3 py-2 hover:bg-slate-100" @click="dialog?.close()">Close</button>
        </header>
        <p v-if="loading" role="status">Loading image…</p>
        <p v-else-if="error" role="alert" class="text-sm text-rose-700">{{ error }}</p>
        <img v-else-if="imageUrl" :src="imageUrl" :alt="file.name" class="max-h-[72vh] max-w-full object-contain" @error="error = 'Could not display this image.'">
    </dialog>
    <p v-if="error && !dialog?.open" role="alert" class="text-sm text-rose-700">{{ error }}</p>
</template>
