// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {reactive, readonly} from 'vue';
import {apiClient} from '../api/client';
import defaultLogo from '../assets/thitsaworks_logo.jpg';

interface AppearanceVersions {
    PORTAL_LOGO: string | null;
    PORTAL_FAVICON: string | null;
}

interface VersionsResponse {
    enabled: boolean;
    versions: AppearanceVersions;
}

interface AppearanceState {
    enabled: boolean;
    logoUrl: string;
    faviconUrl: string;
}

const state = reactive<AppearanceState>({
    enabled: false,
    logoUrl: defaultLogo,
    faviconUrl: defaultLogo,
});

export const appearanceStore = {
    state: readonly(state),
};

async function downloadAsset(key: keyof AppearanceVersions, version: string | null): Promise<Blob | null> {
    if (!version) return null;

    try {
        const response = await apiClient.download(`/system-assets/${key}?v=${encodeURIComponent(version)}`);
        const blob = await response.blob();
        return blob.size > 0 && blob.type.startsWith('image/') ? blob : null;
    } catch {
        console.warn(`[appearance] Could not load ${key}. Using the default image.`);
        return null;
    }
}

function replaceUrl(previous: string, image: Blob | null): string {
    if (previous.startsWith('blob:')) URL.revokeObjectURL(previous);
    return image ? URL.createObjectURL(image) : defaultLogo;
}

export async function loadAppearanceStore(): Promise<void> {
    try {
        const {enabled, versions} = await apiClient.get<VersionsResponse>('/system-assets/versions');

        if (!enabled) {
            clearAppearanceStore();
            return;
        }

        const [logo, favicon] = await Promise.all([
            downloadAsset('PORTAL_LOGO', versions.PORTAL_LOGO),
            downloadAsset('PORTAL_FAVICON', versions.PORTAL_FAVICON),
        ]);

        state.enabled = true;
        state.logoUrl = replaceUrl(state.logoUrl, logo);
        state.faviconUrl = replaceUrl(state.faviconUrl, favicon);
    } catch {
        clearAppearanceStore();
        console.warn('[appearance] Could not load portal appearance. Using default images.');
    }
}

export function clearAppearanceStore(): void {
    state.enabled = false;
    state.logoUrl = replaceUrl(state.logoUrl, null);
    state.faviconUrl = replaceUrl(state.faviconUrl, null);
}
