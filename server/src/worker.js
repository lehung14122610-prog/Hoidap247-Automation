/** Cloudflare Worker entrypoint — chỉ nối các thành phần; không chứa logic. */
import { handle, scheduled } from './router.js';

export default { fetch: handle, scheduled };
export { MetricsCoordinator } from './metrics-coordinator.js';
