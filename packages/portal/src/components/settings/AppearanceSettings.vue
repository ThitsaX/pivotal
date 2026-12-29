<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright 2024-2026 ThitsaWorks Pte. Ltd. -->

<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from 'vue';
import {appearanceStore} from '../../stores/appearance.store';

const modes = [
    {key: 'both', label: 'Logo & favicon', hint: 'Upload one logo. We’ll generate a 64 × 64 PNG favicon from it.'},
    {key: 'logo', label: 'Logo only', hint: 'Only the portal logo will change. The browser favicon will stay the same.'},
    {key: 'favicon', label: 'Favicon only', hint: 'Only the browser favicon will change. The portal logo will stay the same.'},
] as const;

type UploadMode = typeof modes[number];

const selectedMode = ref<UploadMode>(modes[0]);
const faviconOnly = computed(() => selectedMode.value.key === 'favicon');
const allowedExtensions = computed(() => faviconOnly.value ? ['.png', '.ico'] : ['.png', '.jpg', '.jpeg']);
const fileInput = ref<HTMLInputElement | null>(null);
const selectedFile = ref<File | null>(null);
const previewUrl = ref('');
const error = ref('');

const logoPreview = computed(() =>
    previewUrl.value && !faviconOnly.value ? previewUrl.value : appearanceStore.state.logoUrl,
);
const faviconPreview = computed(() =>
    previewUrl.value && selectedMode.value.key !== 'logo' ? previewUrl.value : appearanceStore.state.faviconUrl,
);

function clearSelection(): void {
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
    previewUrl.value = '';
    selectedFile.value = null;
    error.value = '';
}

watch(faviconOnly, clearSelection);
onBeforeUnmount(clearSelection);

async function selectImage(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    input.value = '';
    clearSelection();

    const favicon = faviconOnly.value;
    if (file.size > (favicon ? 256 * 1024 : 1024 * 1024)) {
        error.value = favicon ? 'Choose a favicon up to 256 KB.' : 'Choose a logo up to 1 MB.';
        return;
    }

    const dot = file.name.lastIndexOf('.');
    const extension = dot > 0 ? file.name.slice(dot).toLowerCase() : '';
    if (!allowedExtensions.value.includes(extension)) {
        error.value = favicon ? 'Choose a PNG or ICO file.' : 'Choose a PNG or JPEG file.';
        return;
    }

    selectedFile.value = file;
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        if (image.naturalWidth !== image.naturalHeight) {
            throw new Error('Choose a square image with equal width and height.');
        }
        const minimum = favicon ? (extension === '.ico' ? 16 : 32) : 200;
        if (image.naturalWidth < minimum) {
            throw new Error(`Choose an image at least ${minimum} × ${minimum} pixels.`);
        }
        if (selectedFile.value === file) previewUrl.value = url;
    } catch (cause) {
        if (selectedFile.value !== file) return;
        selectedFile.value = null;
        error.value = cause instanceof Error && !(cause instanceof DOMException)
            ? cause.message : 'Unable to read this image. Choose another file.';
    } finally {
        if (previewUrl.value !== url) URL.revokeObjectURL(url);
    }
}
</script>

<template>
    <section class="max-w-6xl overflow-hidden rounded-2xl border border-slate-200 bg-card shadow-soft">
        <div class="grid xl:grid-cols-[1.2fr_1fr]">
            <div class="space-y-6 p-5 sm:p-7">
                <fieldset>
                    <legend class="text-base font-semibold text-ink">What would you like to update?</legend>
                    <div class="mt-3 flex flex-col gap-1 rounded-xl bg-slate-100 p-1 sm:flex-row">
                        <label v-for="option in modes" :key="option.key" class="flex-1 cursor-pointer">
                            <input v-model="selectedMode" class="peer sr-only" type="radio" name="appearance-mode" :value="option">
                            <span
                                class="block rounded-lg border border-transparent px-2 py-2.5 text-center text-sm font-semibold text-muted peer-checked:border-sky-200 peer-checked:bg-white peer-checked:text-sky-700 peer-checked:shadow-sm peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
                            >
                                {{ option.label }}
                            </span>
                        </label>
                    </div>
                    <p class="mt-3 text-sm leading-5 text-muted" aria-live="polite">{{ selectedMode.hint }}</p>
                </fieldset>

                <div>
                    <h2 class="text-sm font-semibold text-ink">
                        {{ faviconOnly ? 'Browser favicon' : 'Portal logo' }}
                    </h2>
                    <div class="mt-2 flex flex-col items-center rounded-xl border border-dashed border-sky-300 bg-sky-50/40 px-3 py-6 text-center">
                        <input ref="fileInput" hidden type="file" :accept="allowedExtensions.join(',')" @change="selectImage">
                        <img v-if="previewUrl" :src="previewUrl" class="mb-3 h-16 w-16 object-contain" alt="Selected image">
                        <svg v-else class="mb-3 h-7 w-7 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                            <path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                        <p v-if="selectedFile" class="mb-2 max-w-full break-all text-sm text-ink">{{ selectedFile.name }}</p>
                        <button type="button" class="rounded-lg border border-sky-200 bg-white px-4 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-50" @click="fileInput?.click()">
                            {{ previewUrl ? 'Change image' : 'Choose image' }}
                        </button>
                        <p class="mt-3 text-xs text-muted">
                            {{ faviconOnly ? 'PNG or ICO · Up to 256 KB' : 'PNG or JPEG · Up to 1 MB' }}
                        </p>
                    </div>
                    <p v-if="error" role="alert" class="mt-2 text-sm text-red-700">{{ error }}</p>
                    <p class="mt-2 text-xs leading-5 text-muted">
                        Square image · {{ faviconOnly ? '64 × 64 px' : '512 × 512 px' }} recommended
                    </p>
                </div>
            </div>

            <div class="space-y-5 border-t border-slate-200 bg-canvas/60 p-5 sm:p-7 xl:border-l xl:border-t-0">
                <h2 class="text-base font-semibold text-ink">Preview</h2>
                <div>
                    <div class="mb-2 flex items-center justify-between text-sm font-medium text-muted">
                        Portal sidebar
                        <span v-if="faviconOnly" class="text-xs">Unchanged</span>
                    </div>
                    <div class="flex min-h-28 items-center gap-3 rounded-xl border bg-[#f7fbff] px-4"
                         :class="faviconOnly ? 'border-slate-200' : 'border-sky-300'">
                        <div class="rounded-xl border border-[#3d257f]/30 bg-white p-1.5">
                            <img :src="logoPreview" alt="Portal logo" class="h-7 w-7 object-contain">
                        </div>
                        <div>
                            <p class="font-display text-xs uppercase tracking-[0.18em] text-accent sm:text-sm">Pivotal Portal</p>
                            <p class="mt-1 text-[11px] text-slate-500">Built by <span class="text-[#3d257f]">ThitsaWorks</span></p>
                        </div>
                    </div>
                </div>
                <div>
                    <div class="mb-2 flex items-center justify-between text-sm font-medium text-muted">
                        Browser tab
                        <span v-if="selectedMode.key === 'logo'" class="text-xs">Unchanged</span>
                    </div>
                    <div class="overflow-hidden rounded-xl border bg-slate-200/70"
                         :class="selectedMode.key === 'logo' ? 'border-slate-200' : 'border-sky-300'">
                        <div class="mx-3 mt-3 flex max-w-56 items-center gap-2 rounded-t-lg bg-white px-3 py-2 text-xs text-ink">
                            <img :src="faviconPreview" alt="Browser favicon" class="h-4 w-4 object-contain">
                            Pivotal Portal
                            <span class="ml-auto text-base" aria-hidden="true">×</span>
                        </div>
                        <div class="bg-white px-3 py-2.5" aria-hidden="true">
                            <div class="h-5 rounded-full bg-slate-100"></div>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <footer class="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-4 sm:px-7">
            <button type="button" disabled class="text-sm font-semibold text-muted disabled:opacity-60">Restore default</button>
            <div class="flex gap-2">
                <button type="button" :disabled="!selectedFile && !error" @click="clearSelection" class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-ink disabled:opacity-60">Cancel</button>
                <button type="button" disabled class="rounded-lg bg-accentWarm px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Save changes</button>
            </div>
        </footer>
    </section>
</template>
