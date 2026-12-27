// Staging boundaries for the account tests in this directory only. These
// factories are never imported by a server entry point or the manual ZIP.
const closed = names => names.split(' ').map(name =>
    'export function ' + name + '() { throw Error("outside account fixture"); }').join('\n');

export const substitutes = {
    'lib/constants.js': `
        export const FIREBASE_PROJECT_ID = 'demo-geolab-access';
        export const ADMIN_EMAIL = 'owner@accounts.invalid', FIREBASE_API_KEY = 'unused-in-fixture';
        export const WEB_ORIGINS = ['https://staff.invalid'];
        export const FREE_DAILY_LIMIT = 10, MAX_REFERRAL_REWARDS_PER_USER = 2, PRO_REASONING_DAILY_LIMIT = 10;
        export const MAX_REWRITE_CONTENT_LENGTH = 0, MAX_REWRITE_INSTRUCTION_LENGTH = 0, MAX_ATTENDANCE_DAILY = 0;`,
    'lib/crypto-service.js': closed('openPayload sealPayload hmacMatches') + `
        export function fromBase64Url(value) {
            return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
        }`,
    'lib/config-service.js': closed('projectForClient projectForStaff getAiGatewayUrl getAutoRouterConfig getModelLimits invalidateConfig updateConfig') + `
        export const CONFIG_ALLOWED = [];
        export const getConfig = async () => ({});
        export const getPlanQuotas = () => ({freeDailyCredits:100, proDailyCredits:400});`,
    'lib/models.js': closed('isDollarQuotaProvider isVndQuotaProvider normalizeTierPool') + `
        export const ALL_PROVIDERS=[], ADVANCED_PROFILES=[], PRO_ONLY_PROFILES=[], REASONING_PROFILES=[];
        export const PROVIDER_LABELS={}, TIER_POOL_KEYS={}, BEEKNOEE_DEFAULT_KEY_BUDGET_VND=0;
        export const DEPLOY_DEFAULT_KEY_BUDGET_USD=0, INTELLAVUS_DEFAULT_KEY_BUDGET_USD=0;
        export const listStaffSelectableModels = () => [];` +
        ['BEEKNOEE', 'DEPLOY', 'GROQ', 'IFM', 'INTELLAVUS', 'OPENROUTER'].map(prefix =>
            'export const ' + prefix + '_MODELS=[], ' + prefix + '_MODEL_IDS=[];').join('\n'),
    'lib/decision-router.js': closed('buildAllowedCandidates normalizeAutoRouterConfig routeWithDecisionModel') +
        'export const DECISION_MODEL_ID = "";',
    'lib/metric-keys.js': closed('metricField'),
    'lib/prompts.js': closed('resolvePrompts'),
    'lib/release-service.js': closed('uploadRelease downloadRelease latestReleaseInfo'),
    'key-store.js': closed('normalizeProvider') + 'export const keyStore = {};',
    'metrics-coordinator.js': closed('flushMetrics callCoordinator countCollections') +
        'export class MetricsCoordinator {} export const publish = async () => {};',
    'ai-gateway.js': closed('handleSolve handleDrawGeometry handleAiLabRun generateText'),
    'blog-service.js': 'export {};',
};
