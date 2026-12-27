// Test-only, in a fresh Node process. Run the production Worker entry and
// routing code without importing any credentials, live identity or providers.
import { registerHooks } from 'node:module';
import { stubs } from './worker-stubs.mjs';
export { stubs };
const server = new URL('../../server/src/', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(server) && Object.hasOwn(stubs, specifier)) {
      return { url: 'data:text/javascript,' + encodeURIComponent(stubs[specifier]), shortCircuit: true };
    }
    return next(specifier, context);
  },
});
let worker;
try {
  worker = (await import('../../server/src/worker.js')).default;
} finally {
  hooks.deregister();
}
export { worker as fixtureWorker };
export const path = '/api/v2/admin/geometry/validate';
export const call = (body, role, method = 'POST') => {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers['X-Fixture-Role'] = role;
  return worker.fetch(new Request('https://staging.invalid' + path, {
    method, headers, ...(method === 'POST' && { body }),
  }), {}, {});
};
