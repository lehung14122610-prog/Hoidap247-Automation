// Test-only boundary definitions. Never include in a release package.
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
