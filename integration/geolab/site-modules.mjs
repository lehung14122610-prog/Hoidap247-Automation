// Import only the files required by the synthetic staff panel.
import { readFile } from 'node:fs/promises';

const admin = new URL('../../website/Deploys/admin/ai/', import.meta.url);
export async function siteModules() {
    const modules = new Map();
    for (const name of ['bootstrap.mjs', 'geo-labs.mjs', 'bridge.mjs']) {
        modules.set('/' + name, await readFile(new URL(name, admin), 'utf8'));
    }
    modules.set('/site-demo.mjs', await readFile(new URL('./site-demo.mjs', import.meta.url), 'utf8'));
    // Supply no-op named exports for unrelated admin modules; don't execute
    // their real startup hooks in the fixture.
    const imports = /import\s*\{([^}]+)\}\s*from\s*'\.\/([\w-]+\.mjs)'/g;
    for (const [, list, file] of modules.get('/bootstrap.mjs').matchAll(imports)) {
        if (modules.has('/' + file)) continue;
        const names = list.split(',').map(s => s.trim()).filter(Boolean);
        if (!names.every(name => /^\w+$/.test(name))) throw Error('Unexpected import in fixture');
        modules.set('/' + file, names.map(name => 'export function ' + name + '() {}').join('\n'));
    }
    return modules;
}
