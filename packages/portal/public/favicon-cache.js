// SPDX-License-Identifier: Apache-2.0
// Copyright 2024-2026 ThitsaWorks Pte. Ltd.

try {
    const cached = localStorage.getItem('pivotal.portal.favicon');
    const favicon = document.querySelector('link[rel="icon"]');
    if (favicon && cached && /^data:image\/(png|x-icon|vnd\.microsoft\.icon);base64,/i.test(cached)) {
        favicon.href = cached;
    }
} catch {
    // Browser storage can be unavailable. Keep the default favicon.
}
