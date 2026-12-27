import './bootstrap.mjs';

let authenticated = false;
window.AdminLegacy = Object.freeze({
    get isAuthenticated() { return authenticated; },
    isAdmin: () => false,
    async request(path, options) {
        if (!authenticated || path !== '/api/v2/admin/geometry/validate' || options.method !== 'POST') {
            throw Error('Unexpected fixture request');
        }
        const response = await fetch(path, { ...options, credentials: 'omit' });
        const data = await response.json();
        if (!response.ok) throw Object.assign(Error('rejected'), { status: response.status });
        // Exercise stale replies even when a bridge has already read a response.
        if (document.getElementById('defer').checked) {
            const release = document.getElementById('release');
            release.hidden = false;
            await new Promise(resolve => release.addEventListener('click', resolve, { once: true }));
            release.hidden = true;
        }
        return data;
    },
});
document.getElementById('logout').addEventListener('click', () => { authenticated = false; });
document.getElementById('login').addEventListener('click', () => {
    authenticated = true;
    window.dispatchEvent(new Event('admin:authenticated'));
});
