// Load only the entitlement test's approved service modules and local substitutes.
import { registerHooks } from 'node:module';
import { substitutes } from './access-boundaries.mjs';
const base = new URL('../../server/src/', import.meta.url).href;
const hook = registerHooks({
    resolve(specifier, context, next) {
        if (context.parentURL?.startsWith(base) && specifier.startsWith('.')) {
            const key = new URL(specifier, context.parentURL).href;
            if (key.startsWith(base) && Object.hasOwn(substitutes, key.slice(base.length))) {
                return { url: 'data:text/javascript,' + encodeURIComponent(substitutes[key.slice(base.length)]), shortCircuit: true };
            }
        }
        return next(specifier, context);
    },
});
let harness;
try { harness = await import('./access-entry.mjs'); } finally { hook.deregister(); }
export default harness;
