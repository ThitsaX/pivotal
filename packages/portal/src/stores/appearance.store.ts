// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.
import {reactive, readonly} from 'vue';
import {apiClient} from '../api/client';
import defaultLogo from '../assets/thitsaworks_logo.jpg';
import {toastStore} from './toast.store';

export type AppearanceMode = 'both' | 'logo' | 'favicon';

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
    versions: AppearanceVersions;
    logoUrl: string;
    faviconUrl: string;
}

const state = reactive<AppearanceState>({
    enabled: false,
    versions: {PORTAL_LOGO: null, PORTAL_FAVICON: null},
    logoUrl: defaultLogo,
    faviconUrl: typeof document === 'undefined' ? defaultLogo : document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.href ?? defaultLogo,
});

export const appearanceStore = {
    state: readonly(state),
};

export async function uploadAppearance(mode: AppearanceMode, file: File): Promise<void> {
    const key = mode === 'favicon' ? 'PORTAL_FAVICON' : 'PORTAL_LOGO';
    const formData = new FormData();
    formData.append('file', file);
    if (mode === 'both') {
        formData.append('generateFavicon', 'true');
    }

    await apiClient.put(`/system-assets/${key}`, formData);
}

// Return the mode to retry on partial success. Let complete failures propagate.
export async function restoreAppearance(mode: AppearanceMode): Promise<'logo' | 'favicon' | null> {
    if (mode !== 'both') {
        const key = mode === 'logo' ? 'PORTAL_LOGO' : 'PORTAL_FAVICON';
        await apiClient.delete(`/system-assets/${key}`);
        return null;
    }

    const [logo, favicon] = await Promise.allSettled([
        apiClient.delete('/system-assets/PORTAL_LOGO'),
        apiClient.delete('/system-assets/PORTAL_FAVICON'),
    ]);

    if (logo.status === 'rejected' && favicon.status === 'rejected') throw logo.reason;
    if (logo.status === 'rejected') return 'logo';
    if (favicon.status === 'rejected') return 'favicon';
    return null;
}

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

async function cacheFavicon(image: Blob | null): Promise<void> {
    try {
        if (!image) {
            localStorage.removeItem('pivotal.portal.favicon');
            return;
        }

        const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(image);
        });
        localStorage.setItem('pivotal.portal.favicon', dataUrl);
    } catch {
        // The favicon still works for this session if browser storage is unavailable.
    }
}

export async function loadAppearanceStore(): Promise<boolean> {
    try {
        const {enabled, versions} = await apiClient.get<VersionsResponse>('/system-assets/versions');

        if (!enabled) {
            clearAppearanceStore();
            state.faviconUrl = replaceUrl(state.faviconUrl, null);
            return false;
        }

        const [logo, favicon] = await Promise.all([
            downloadAsset('PORTAL_LOGO', versions.PORTAL_LOGO),
            downloadAsset('PORTAL_FAVICON', versions.PORTAL_FAVICON),
        ]);

        if (favicon || !versions.PORTAL_FAVICON) {
            await cacheFavicon(favicon);
        }

        state.enabled = true;
        state.versions = versions;
        state.logoUrl = replaceUrl(state.logoUrl, logo);
        state.faviconUrl = replaceUrl(state.faviconUrl, favicon);
        if ((versions.PORTAL_LOGO && !logo) || (versions.PORTAL_FAVICON && !favicon)) {
            toastStore.show({
                id: 'appearance-load-failed',
                tone: 'warning',
                message: 'Could not load the portal appearance. Please refresh the page.',
            });
        }
        return true;
    } catch {
        clearAppearanceStore();
        state.faviconUrl = replaceUrl(state.faviconUrl, null);
        console.warn('[appearance] Could not load portal appearance. Using default images.');
        return false;
    }
}

export function clearAppearanceStore(): void {
    state.enabled = false;
    state.versions = {PORTAL_LOGO: null, PORTAL_FAVICON: null};
    state.logoUrl = replaceUrl(state.logoUrl, null);
}
