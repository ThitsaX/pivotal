<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copyright 2024-2026 ThitsaWorks Pte. Ltd. -->

<script setup lang="ts">
import {computed} from 'vue';
import AccessDeniedPanel from '../../components/admin/AccessDeniedPanel.vue';
import AppearanceSettings from '../../components/settings/AppearanceSettings.vue';
import {authStore} from '../../stores/auth.store';

const hasPermission = computed((): boolean => authStore.hasPermission('settings.appearance.update'));
</script>

<template>
    <AccessDeniedPanel v-if="!hasPermission" />

    <div v-else class="space-y-5">
        <header>
            <p class="font-display text-xs uppercase tracking-[0.22em] text-accent">Settings</p>
            <h1 class="mt-1 text-2xl font-semibold text-ink">Appearance</h1>
            <p class="mt-1 text-sm text-slate-500">
                Customize the portal logo and browser favicon for all users.
            </p>
        </header>

        <AppearanceSettings />
    </div>
</template>
