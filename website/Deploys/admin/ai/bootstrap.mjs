import {
    applyAutoRouterConfigToUI,
    applyConfigToUI,
    clearAutoRouterTestImage,
    connectAdminSSE,
    loadAutoRouterTestSample,
    loadConfigFromApi,
    onAutoRouterFormChange,
    onAutoRouterTestImageChange,
    onModelChange,
    refreshAutoRouterPreview,
    saveAiModelConfig,
    saveAutoRouterConfig,
    setupRealtimeAiConfig,
    switchAiSubTab,
    testDecisionRouter,
    toggleExtendReasoning
} from './gateway.mjs';
import {
    addApiKey,
    addDeployApiKey,
    addEncryptedApiKey,
    addIntellavusApiKey,
    autoSyncApiKeysToWorkerKV,
    copyRevealedApiKey,
    copyRevealedDeployApiKey,
    copyRevealedIntellavusApiKey,
    deduplicateApiKeys,
    deduplicateDeployApiKeys,
    deduplicateIntellavusApiKeys,
    editDeployKeyBudget,
    editIntellavusKeyBudget,
    exportGeminiKeysExcel,
    refreshWorkerKeyBadge,
    removeApiKey,
    removeDeployApiKey,
    removeEncryptedApiKey,
    removeIntellavusApiKey,
    resetDeployKeyBalance,
    resetIntellavusKeyBalance,
    revealApiKey,
    revealDeployApiKey,
    revealIntellavusApiKey,
    syncApiKeysToWorkerManually,
    syncDeployApiKeysManually,
    syncIntellavusApiKeysManually,
    testAllApiKeys,
    testAllDeployApiKeys,
    testAllIntellavusApiKeys,
    testApiKey,
    testDeployApiKey,
    testIntellavusApiKey,
    toggleApiKeyStatus,
    toggleDeployApiKeyStatus,
    toggleIntellavusApiKeyStatus
} from './api-keys.mjs';
import {
    BUILTIN_INTELLAVUS_MODELS,
    addCustomGeminiModel,
    getCustomModelsState,
    normalizeCustomModel,
    populateCustomGeminiDropdowns,
    removeCustomGeminiModel,
    renderIntellavusModelCreditsCards
} from './custom-models.mjs';
import {
    clearGeometryPromptToDefault,
    initAdminSubjectPrompts,
    loadDefaultGeometryPrompt,
    onGeometryPromptP4Changed,
    onPromptSubjectInputChanged,
    resetTermsAiSystemPrompt,
    resetActiveSubjectPromptToDefault,
    resetSystemPrompts,
    rewriteTermsWithAi,
    saveActiveSubjectPrompt,
    saveSystemPrompts,
    switchPromptSubjectTab,
    toggleTermsAiSystemPrompt
} from './prompts.mjs';
import {
    applyGeometryDrawConfigToUI,
    resetGeometrySystemPrompt,
    saveGeometryDrawConfig
} from './geometry.mjs';
import {
    adjustGeoSandboxZoom,
    copyGeoSandboxCommands,
    downloadGeoSandboxPng,
    loadGeoSandboxPreset,
    rerenderLastSandboxBlueprint,
    runGeometrySandboxLocalPreview,
    runGeometrySandboxTest,
    switchGeoSandboxInspectorTab
} from './geo-labs.mjs';
import {
    filterDeployMatrixTable,
    filterIntellavusMatrixTable,
    filterMatrixTable,
    handleRealtimeAiMetricsSSE,
    loadAiMetricsRealtime,
    resetAllDeployCooldowns,
    resetAllIntellavusCooldowns,
    resetAllKeyCooldowns,
    resetDeployKeyCooldown,
    resetIntellavusKeyCooldown,
    resetSingleKeyCooldown,
    startAiMetricsPolling,
    stopAiMetricsPolling,
    switchMetricsProviderFilter
} from './metrics.mjs';
import {
    clearAiCallsHistory,
    clearCachedAiCalls,
    closeAiCallDetail,
    copyAiCallDetailSection,
    handleRealtimeAiCallSSE,
    loadAiCallsHistory,
    loadTokenHistory,
    openAiCallDetail,
    renderAiCallsTableFromCache
} from './telemetry.mjs';
import {
    applyLabPromptToSection4,
    clearAiLabHistory,
    clearAiLabImages,
    copyAiLabOutput,
    deleteAiLabPreset,
    initAiLabsUI,
    loadAiLabPreset,
    loadAiLabSample,
    loadSystemPromptToLab,
    onAiLabImagesSelected,
    removeAiLabImage,
    restoreAiLabHistory,
    runAiLabExperiment,
    saveAiLabPreset,
    setAiLabMode,
    stopAiLabExperiment,
    syncAiLabThinkingOptions,
    toggleAiLabSeparatePromptB,
    toggleAiLabViewMode,
    updateLabPromptStats
} from './ai-labs.mjs';

let started = false;

function start() {
    if (started || !window.AdminLegacy?.isAuthenticated) return;
    started = true;
    setupRealtimeAiConfig();
    if (window.AdminLegacy.isAdmin()) autoSyncApiKeysToWorkerKV();
}

window.addEventListener('admin:authenticated', start);
window.addEventListener('admin-ai:metrics', event => handleRealtimeAiMetricsSSE(event.detail));
window.addEventListener('admin-ai:telemetry', event => handleRealtimeAiCallSSE(event.detail));
window.addEventListener('admin-ai:telemetry-clear', clearCachedAiCalls);
window.addEventListener('admin-ai:telemetry-request', () => loadAiCallsHistory());
window.addEventListener('admin-ai:metrics-request', () => loadAiMetricsRealtime());
window.addEventListener('admin-ai:metrics-start', startAiMetricsPolling);
window.addEventListener('admin-ai:metrics-stop', stopAiMetricsPolling);
window.addEventListener('admin-ai:labs-open', () => initAiLabsUI());

// The only global exposed by the AI feature set. It contains UI actions only;
// requests stay inside AdminLegacy's authenticated capability bridge.
window.AdminAI = Object.freeze({
    get customModels() { return getCustomModelsState(); },
    get intellavusModels() { return BUILTIN_INTELLAVUS_MODELS; },
    normalizeCustomModel,
    start,
    autoSyncKeys: autoSyncApiKeysToWorkerKV,
    addApiKey,
    addDeployApiKey,
    addIntellavusApiKey,
    addCustomGeminiModel,
    addEncryptedApiKey,
    adjustGeoSandboxZoom,
    applyAutoRouterConfigToUI,
    applyConfigToUI,
    applyGeometryDrawConfigToUI,
    applyLabPromptToSection4,
    clearAiLabHistory,
    clearAiLabImages,
    clearAutoRouterTestImage,
    clearAiCallsHistory,
    clearGeometryPromptToDefault,
    copyAiLabOutput,
    copyGeoSandboxCommands,
    copyRevealedApiKey,
    copyRevealedDeployApiKey,
    copyRevealedIntellavusApiKey,
    deduplicateApiKeys,
    deduplicateDeployApiKeys,
    deduplicateIntellavusApiKeys,
    deleteAiLabPreset,
    downloadGeoSandboxPng,
    editDeployKeyBudget,
    editIntellavusKeyBudget,
    exportGeminiKeysExcel,
    filterDeployMatrixTable,
    filterIntellavusMatrixTable,
    filterMatrixTable,
    initAiLabsUI,
    loadAiCallsHistory,
    loadAiLabPreset,
    loadAiLabSample,
    loadSystemPromptToLab,
    loadTokenHistory,
    openAiCallDetail,
    closeAiCallDetail,
    copyAiCallDetailSection,
    loadAutoRouterTestSample,
    loadDefaultGeometryPrompt,
    loadGeoSandboxPreset,
    loadAiMetricsRealtime,
    onAiLabImagesSelected,
    onAutoRouterFormChange,
    onAutoRouterTestImageChange,
    onGeometryPromptP4Changed,
    onModelChange,
    onPromptSubjectInputChanged,
    refreshAutoRouterPreview,
    refreshWorkerKeyBadge,
    removeAiLabImage,
    removeApiKey,
    removeCustomGeminiModel,
    removeDeployApiKey,
    removeIntellavusApiKey,
    removeEncryptedApiKey,
    renderAiCallsTableFromCache,
    rerenderLastSandboxBlueprint,
    resetActiveSubjectPromptToDefault,
    resetAllDeployCooldowns,
    resetAllIntellavusCooldowns,
    resetAllKeyCooldowns,
    resetDeployKeyBalance,
    resetDeployKeyCooldown,
    resetIntellavusKeyBalance,
    resetIntellavusKeyCooldown,
    resetGeometrySystemPrompt,
    resetSingleKeyCooldown,
    resetSystemPrompts,
    resetTermsAiSystemPrompt,
    restoreAiLabHistory,
    revealApiKey,
    revealDeployApiKey,
    revealIntellavusApiKey,
    rewriteTermsWithAi,
    runAiLabExperiment,
    runGeometrySandboxLocalPreview,
    runGeometrySandboxTest,
    saveActiveSubjectPrompt,
    saveAiLabPreset,
    saveAiModelConfig,
    saveAutoRouterConfig,
    saveGeometryDrawConfig,
    saveSystemPrompts,
    setAiLabMode,
    startMetrics: startAiMetricsPolling,
    stopAiLabExperiment,
    stopMetrics: stopAiMetricsPolling,
    switchAiSubTab,
    switchGeoSandboxInspectorTab,
    switchMetricsProviderFilter,
    switchPromptSubjectTab,
    syncApiKeysToWorkerManually,
    syncAiLabThinkingOptions,
    syncDeployApiKeysManually,
    syncIntellavusApiKeysManually,
    testAllApiKeys,
    testAllDeployApiKeys,
    testAllIntellavusApiKeys,
    testApiKey,
    testDeployApiKey,
    testIntellavusApiKey,
    testDecisionRouter,
    toggleAiLabSeparatePromptB,
    toggleAiLabViewMode,
    toggleApiKeyStatus,
    toggleDeployApiKeyStatus,
    toggleIntellavusApiKeyStatus,
    toggleExtendReasoning,
    toggleTermsAiSystemPrompt,
    updateLabPromptStats,
    updateUsagePreview: () => window.updateAdminUsageBarPreview?.()
});

// Preserve the original immediate prompt defaults without starting privileged I/O.
initAdminSubjectPrompts({});
populateCustomGeminiDropdowns();
renderIntellavusModelCreditsCards();
start();
