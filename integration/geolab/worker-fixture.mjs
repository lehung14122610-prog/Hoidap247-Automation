// Test-only, in a fresh Node process. Run the production Worker entry and
// routing code without importing any credentials, live identity or providers.
import { registerHooks } from 'node:module';
export const stubs = {
  './auth-service.js': `
    export const authenticate = async () => { throw Error('unexpected authentication'); };
    export async function requireLevel(req, env, required) {
      if (required !== 'contributor') throw Error('unexpected role');
      const role = req.headers.get('X-Fixture-Role');
      if (role !== 'contributor' && role !== 'admin') {
        throw Object.assign(Error('fixture denied'), {status: role ? 403 : 401});
      }
      return { identity: { uid: req.headers.get('X-Fixture-User') || 'fixture' }, roles: { role } };
    }`,
  './metrics-coordinator.js': 'export class MetricsCoordinator {}; export function flushMetrics() {throw Error("metrics");}',
  './ai-gateway.js': `
    export function handleSolve() {throw Error('solve is out of scope');}
    export { handleSolve as handleDrawGeometry, handleSolve as handleAiLabRun };`,
  './lib/release-service.js': 'export const downloadRelease = null, latestReleaseInfo = null;',
  './admin-service.js': `
    const unavailable = () => () => {throw Error('unrelated admin handler');};
    export { unavailable as listCollection, unavailable as deleteDocument };`,
  './user-service.js': 'export {};',
  './blog-service.js': 'export {};',
  './constants.js': 'export const WEB_ORIGINS = ["https://staff.invalid"];',
};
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
