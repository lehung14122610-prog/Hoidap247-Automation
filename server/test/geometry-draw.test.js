import test from 'node:test';
import assert from 'node:assert/strict';

import {
    extractAndStripGeometryTrigger,
    postProcessAnswer,
    buildSolvePrompts,
    GEOMETRY_TRIGGER_TOKEN,
    resolveSubjectKey,
    DEFAULT_SUBJECT_PROMPTS,
    resolvePrompts
} from '../src/lib/prompts.js';
import {
    buildCleanPayloadForModel,
    compileVietnameseGeometryLocally,
    extractProblemCapitalPoints,
    normalizeGeometryRawFields,
    projectGeometryConfigForClient,
    recoverJsonBlueprintFromText,
    resolveGeometryDrawConfig,
    sanitizeAndHealBlueprint,
    MASTER_ZERO_INTERPOLATION_PROMPT,
    COMPACT_SGK_PROMPT
} from '../src/lib/geometry-draw-service.js';
import { projectForClient } from '../src/lib/config-service.js';
import { buildUsageBarSummary, computeQuestionUsageCost, evaluateQuota } from '../src/lib/quota-service.js';

test('extractAndStripGeometryTrigger: detects and strips T-P-R-A-D-T-B-D cleanly in all positions', () => {
    const sample1 = 'Xét $\\triangle ABC$ vuông tại $A$, ta có $BC = 5\\text{ cm}$.\nT-P-R-A-D-T-B-D';
    const res1 = extractAndStripGeometryTrigger(sample1);
    assert.equal(res1.hasGeometryTrigger, true);
    assert.equal(res1.text, 'Xét $\\triangle ABC$ vuông tại $A$, ta có $BC = 5\\text{ cm}$.');
    assert.equal(res1.text.includes(GEOMETRY_TRIGGER_TOKEN), false);

    const sample2 = 'Lời giải bài toán hình học.\n`T-P-R-A-D-T-B-D`.';
    const res2 = extractAndStripGeometryTrigger(sample2);
    assert.equal(res2.hasGeometryTrigger, true);
    assert.equal(res2.text.includes('T-P-R-A-D-T-B-D'), false);

    // postProcessAnswer must also strip it 100% even if called directly
    const processed = postProcessAnswer(sample1);
    assert.equal(processed.includes('T-P-R-A-D-T-B-D'), false);

    // Algebra problem without trigger
    const algebra = 'Giải phương trình $x^2 - 5x + 6 = 0 \\Rightarrow x = 2$ hoặc $x = 3$.';
    const res3 = extractAndStripGeometryTrigger(algebra);
    assert.equal(res3.hasGeometryTrigger, false);
    assert.equal(res3.text, algebra);
});

test('buildSolvePrompts: injects T-P-R-A-D-T-B-D rule into Math prompts even when legacy custom prompts are passed', () => {
    const { systemInstruction } = buildSolvePrompts({
        question: 'Cho tam giác ABC vuông tại A, đường cao AH.',
        subject: 'Toán Học',
        grade: '9',
        prompts: {
            noImage: 'Prompt cũ chưa có mã kích hoạt hình học.'
        }
    });
    assert.equal(systemInstruction.includes(GEOMETRY_TRIGGER_TOKEN), true);
});

test('sanitizeAndHealBlueprint: AST de-nesting, Rename elimination, DAG Topo sort, capital point rescue & 15 @symbols', () => {
    const problem = 'Cho tam giác ABC vuông tại A, đường cao AH. Trên tia đối của tia BA lấy điểm D sao cho DB = DC. Từ A kẻ đường thẳng song song với phân giác góc CBD cắt CD tại K.';
    const raw = {
        r: 'Phân tích tọa độ A=(0,0)',
        l: ['A', 'B', 'C'],
        c: [
            'H=Intersect(PerpendicularLine(A,Line(B,C)),Line(B,C))',
            'A=Point(0,0)',
            'B=(0,3)',
            'C=(4,0)',
            'Polygon(A,B,C)',
            'Rename(Segment(A,H), "s_ah")'
        ],
        s: [
            'right_angle(B,A,C)',
            'right_angle(A,H,B)',
            'equal_seg(D,B,D,C,1)'
        ],
        h: ['A', 'B'] // cố tình đưa điểm đề bài A, B vào @hide để test cơ chế cứu điểm
    };

    const healed = sanitizeAndHealBlueprint(raw, problem, 'auto');
    assert.ok(healed);

    // 1. A=(0,0) phải được chuẩn hóa từ Point(0,0) và xếp trước lệnh dùng A
    const idxA = healed.commands.findIndex(c => c.startsWith('A='));
    const idxH = healed.commands.findIndex(c => c.startsWith('H='));
    assert.ok(idxA >= 0 && idxH > idxA, 'DAG Topo Sort phải đặt khai báo A trước H');
    assert.equal(healed.commands[idxA], 'A=(0,0)');

    // 2. Điểm đề bài A, B phải được cứu khỏi hidden_objects
    assert.equal(healed.hidden_objects.includes('A'), false);
    assert.equal(healed.hidden_objects.includes('B'), false);
    assert.equal(healed.labeled_points.includes('A'), true);
    assert.equal(healed.labeled_points.includes('H'), true);

    // 3. Clause Completeness Healer tự động bổ sung câu c (D) và câu d (K) bị sót
    assert.ok(healed.commands.some(c => c.startsWith('D=')), 'Phải tự động bổ sung điểm D');
    assert.ok(healed.commands.some(c => c.startsWith('K=')), 'Phải tự động bổ sung điểm K');

    // 4. Kho 15 lệnh @symbols biên dịch đúng Angle và SetDecoration
    assert.ok(healed.compiled_symbol_commands.some(c => c.includes('Angle(B,A,C)')));
    assert.ok(healed.compiled_symbol_commands.some(c => c.includes('SetDecoration(')));
});

test('buildCleanPayloadForModel: enforces JSON schema for Gemini and adapts for Gemma / Lite models', () => {
    const geminiPayload = buildCleanPayloadForModel({
        modelId: 'gemini-3.5-flash-lite',
        systemPrompt: 'System',
        problemText: 'Cho tam giác ABC',
        thinkingLevel: 'low',
        temperature: 0.1,
        topP: 0.85,
        maxOutputTokens: 24576
    });
    assert.equal(geminiPayload.generationConfig.responseMimeType, 'application/json');
    assert.deepEqual(geminiPayload.generationConfig.responseSchema.propertyOrdering, ['r', 'l', 'c', 's', 'h']);
    // Lite model with 'low' auto-upgrades to 'medium'
    assert.equal(geminiPayload.generationConfig.thinkingConfig.thinkingLevel, 'medium');

    const gemmaPayload = buildCleanPayloadForModel({
        modelId: 'gemma-4-27b-it',
        systemPrompt: 'System',
        problemText: 'Cho tam giác ABC',
        thinkingLevel: 'high',
        temperature: 0.1,
        topP: 0.85,
        maxOutputTokens: 16384
    });
    assert.equal(gemmaPayload.generationConfig.responseSchema, undefined);
});

test('compileVietnameseGeometryLocally & Zero-Trust client config projection', () => {
    const bp = compileVietnameseGeometryLocally('Cho đường tròn (O) và điểm M nằm ngoài đường tròn. Kẻ hai tiếp tuyến MA, MB.', 'auto');
    assert.ok(bp);
    assert.ok(bp.commands.length >= 6);
    assert.ok(bp.labeled_points.includes('O'));
    assert.ok(bp.labeled_points.includes('M'));

    const fullConfig = {
        backendUrl: 'https://worker.example.com',
        geometryDrawConfig: {
            enabled: true,
            insertPosition: 'top',
            geoModelFree: 'gemini-3.5-flash-lite',
            geoModelPro: 'gemini-3.6-flash',
            customSystemPrompt: 'SECRET_PROMPT'
        }
    };
    const clientView = projectForClient(fullConfig);
    assert.equal(clientView.geometryDrawConfig, undefined, 'Không được lộ geometryDrawConfig thô cho client thường');
    assert.ok(clientView.betaGeometryDraw);
    assert.equal(clientView.betaGeometryDraw.enabled, true);
    assert.equal(clientView.betaGeometryDraw.geoModelFree, undefined, 'Không được lộ tên model');
    assert.equal(clientView.betaGeometryDraw.customSystemPrompt, undefined, 'Không được lộ system prompt');

    const recovered = recoverJsonBlueprintFromText('```json\n{"r":"ok","l":["A","B"],"c":["A=(0,0)","B=(1,2)"]}\n```');
    assert.ok(recovered);
    assert.deepEqual(recovered.l, ['A', 'B']);
    assert.ok(extractProblemCapitalPoints('Cho tam giác ABC có đường cao AH').includes('H'));
});

test('Usage Bar & 2x Geometry Usage Multiplier: calculates double usage for geometry questions', () => {
    const quotas = {
        freeDailyLimit: 10,
        freeDailyUsage: 100,
        usageCostStandard: 10,
        usageCostAdvanced: 15,
        usageCostReasoning: 25,
        geometryUsageMultiplier: 2
    };

    const normalCost = computeQuestionUsageCost('freeStandard', quotas, false);
    assert.equal(normalCost.baseCost, 10);
    assert.equal(normalCost.totalCost, 10);
    assert.equal(normalCost.extraGeometryCost, 0);

    const geoCost = computeQuestionUsageCost('freeStandard', quotas, true);
    assert.equal(geoCost.baseCost, 10);
    assert.equal(geoCost.multiplier, 2);
    assert.equal(geoCost.totalCost, 20, 'Câu hỏi có vẽ hình phải tốn gấp đôi Usage (20 điểm thay vì 10 điểm)');
    assert.equal(geoCost.extraGeometryCost, 10);

    const reasoningGeoCost = computeQuestionUsageCost('proReasoning', quotas, true);
    assert.equal(reasoningGeoCost.baseCost, 25);
    assert.equal(reasoningGeoCost.totalCost, 50, 'Câu Reasoning có vẽ hình tốn 25 x 2 = 50 điểm Usage');

    const bar = buildUsageBarSummary({ count: 3, geometryCount: 2, usagePoints: 50 }, quotas, false, false);
    assert.equal(bar.usedPoints, 50);
    assert.equal(bar.maxPoints, 100);
    assert.equal(bar.percent, 50);
    assert.equal(bar.remainingPoints, 50);

    const blocked = evaluateQuota({
        usage: { count: 6, geometryCount: 4, usagePoints: 100 },
        isPro: false,
        isUncapped: false,
        isAttendance: false,
        profile: 'freeStandard',
        quotas
    });
    assert.ok(blocked);
    assert.equal(blocked.status, 429);
});

test('Credit System: customDailyCredits & percentage calculation', () => {
    const quotas = {
        freeDailyCredits: 100,
        proDailyCredits: 0,
        creditCostStandard: 10,
        creditCostAdvanced: 15,
        creditCostReasoning: 25,
        creditCostGeometry: 10,
        geometryUsageMultiplier: 2
    };

    // User with customDailyCredits = 250
    const customUser = { customDailyCredits: 250 };
    const bar = buildUsageBarSummary({ count: 5, usagePoints: 100 }, quotas, false, false, customUser);
    assert.equal(bar.maxPoints, 250);
    assert.equal(bar.usedPoints, 100);
    assert.equal(bar.remainingPoints, 150);
    assert.equal(bar.percent, 60, '150 / 250 = 60% remaining quota');
    assert.equal(bar.usedPercent, 40, '100 / 250 = 40% used');
    assert.equal(bar.remainingPercent, 60);

    // Evaluate quota allows cost 20 when limit is 250
    const pass = evaluateQuota({
        usage: { count: 5, usagePoints: 100 },
        isPro: false,
        isUncapped: false,
        isAttendance: false,
        profile: 'freeStandard',
        quotas,
        hasGeometry: true,
        userProfile: customUser
    });
    assert.equal(pass, null, 'Should allow request when within customDailyCredits');

    // Evaluate quota blocks when 240 + 20 > 250
    const blocked = evaluateQuota({
        usage: { count: 12, usagePoints: 240 },
        isPro: false,
        isUncapped: false,
        isAttendance: false,
        profile: 'freeStandard',
        quotas,
        hasGeometry: true,
        userProfile: customUser
    });
    assert.ok(blocked);
    assert.equal(blocked.status, 429);
    assert.ok(blocked.error.includes('100%'), 'Error should show percentage limit exceeded');
});

test('resolveSubjectKey: maps 12 Vietnamese/English subjects to canonical keys', () => {
    assert.equal(resolveSubjectKey('Toán Học'), 'math');
    assert.equal(resolveSubjectKey('Vật lí'), 'physics');
    assert.equal(resolveSubjectKey('Vật lý 10'), 'physics');
    assert.equal(resolveSubjectKey('Hóa Học'), 'chemistry');
    assert.equal(resolveSubjectKey('Sinh Học'), 'biology');
    assert.equal(resolveSubjectKey('Ngữ Văn'), 'literature');
    assert.equal(resolveSubjectKey('Tiếng Anh'), 'english');
    assert.equal(resolveSubjectKey('Tin Học'), 'informatics');
    assert.equal(resolveSubjectKey('Lịch Sử'), 'history');
    assert.equal(resolveSubjectKey('Địa Lí'), 'geography');
    assert.equal(resolveSubjectKey('Giáo dục công dân (GDCD)'), 'gdcd');
    assert.equal(resolveSubjectKey('Kinh tế và pháp luật'), 'gdcd');
    assert.equal(resolveSubjectKey('Công Nghệ'), 'technology');
    assert.equal(resolveSubjectKey('Môn khác'), 'general');
    assert.equal(resolveSubjectKey(''), 'general');
});

test('12-Subject Prompts & Multi-Clause Completeness: builds specialized prompts and mandates solving all clauses (a, b, c, d)', () => {
    const { systemInstruction, userPrompt } = buildSolvePrompts({
        question: 'Cho tam giác ABC. a) Chứng minh... b) Tính diện tích...',
        subject: 'Toán Học',
        grade: '9'
    });

    // 1. Math prompt must contain multi-clause completeness instructions
    assert.ok(systemInstruction.includes('BẮT BUỘC GIẢI ĐẦY ĐỦ 100% TẤT CẢ CÁC Ý (a, b, c, d...)'));
    assert.ok(systemInstruction.includes(GEOMETRY_TRIGGER_TOKEN));

    // 2. User prompt must emphasize solving all clauses (a, b, c, d...)
    assert.ok(userPrompt.includes('giải chi tiết và trọn vẹn tất cả các câu hỏi/ý phụ (a, b, c, d...)'));

    // 3. Chemistry prompt uses IUPAC terminology
    const chem = buildSolvePrompts({
        question: 'Viết phương trình phản ứng của ethanol...',
        subject: 'Hóa Học',
        grade: '11'
    });
    assert.ok(chem.systemInstruction.includes('IUPAC'));
});

test('3D Geometry Support: capital point extraction captures primes (A\', B\', C\', D\') and dashed_seg handles 3D hidden edges', () => {
    // 1. Points with primes in 3D geometry
    const prob3D = "Cho hình lăng trụ tam giác ABC.A'B'C' có đáy ABC là tam giác vuông tại A. Gọi M là trung điểm B'C'.";
    const pts = extractProblemCapitalPoints(prob3D);
    assert.ok(pts.includes("A'"), "Phải nhận diện được điểm A'");
    assert.ok(pts.includes("B'"), "Phải nhận diện được điểm B'");
    assert.ok(pts.includes("C'"), "Phải nhận diện được điểm C'");
    assert.ok(pts.includes('A'));
    assert.ok(pts.includes('B'));
    assert.ok(pts.includes('C'));
    assert.ok(pts.includes('M'));

    // 2. dashed_seg auto-synthesis of missing segment
    const raw3D = {
        r: 'Dựng hình chóp S.ABC',
        l: ['S', 'A', 'B', 'C'],
        c: [
            'A=(-0.8,0.3)',
            'B=(-3.5,-1.8)',
            'C=(3.5,-1.8)',
            'S=(-0.8,4.5)',
            's_bc=Segment(B,C)',
            's_sb=Segment(S,B)',
            's_sc=Segment(S,C)'
        ],
        s: ['dashed_seg(S,A)', 'dashed_seg(A,B)', 'dashed_seg(A,C)'],
        h: []
    };
    const healed = sanitizeAndHealBlueprint(raw3D, 'Cho hình chóp S.ABC', 'auto');
    assert.ok(healed);
    assert.ok(healed.dashed_segments.length >= 3, 'Phải đánh dấu đủ các đoạn nét đứt cho cạnh che khuất');
    // Segments Segment(S,A), Segment(A,B), Segment(A,C) must be auto-synthesized into commands
    assert.ok(healed.commands.some(c => c.includes('Segment(S,A)') || c.includes('Segment(A,S)')));
    assert.ok(healed.commands.some(c => c.includes('Segment(A,B)') || c.includes('Segment(B,A)')));

    // 3. compileVietnameseGeometryLocally handles 3D pyramids and prisms
    const localSABCD = compileVietnameseGeometryLocally('Cho hình chóp S.ABCD có đáy là hình bình hành', 'auto');
    assert.ok(localSABCD);
    assert.ok(localSABCD.commands.some(c => c.startsWith('S=')));
    assert.ok(localSABCD.dashed_segments.length >= 3, 'Chóp S.ABCD phải có nét đứt đáy và trục');
});

test('Model-Level Detailed Credits Matrix & System Prompt Proof Segments (MN)', () => {
    // 1. Kiểm tra tính credits chi tiết theo từng mô hình và thinking level
    const costFlashHigh = computeQuestionUsageCost({ model: 'gemini-3.8-flash', thinkingLevel: 'high' });
    assert.equal(costFlashHigh.baseCost, 30, 'Gemini 3.8 Flash High = 30 credits');
    assert.equal(costFlashHigh.totalCost, 30);

    const costHydrogenXHigh = computeQuestionUsageCost({ model: 'gemini-4-hydrogen', thinkingLevel: 'xhigh' });
    assert.equal(costHydrogenXHigh.baseCost, 40, 'Gemini 4 Hydrogen XHigh = 40 credits');
    assert.equal(costHydrogenXHigh.totalCost, 40);

    const costFlashHighGeo = computeQuestionUsageCost({ model: 'gemini-3.8-flash', thinkingLevel: 'high', hasGeometry: true });
    assert.equal(costFlashHighGeo.totalCost, 60, 'Có vẽ hình nhân hệ số 2x = 60 credits');

    const costFlashMedium = computeQuestionUsageCost({ model: 'gemini-3.8-flash', thinkingLevel: 'medium' });
    assert.equal(costFlashMedium.baseCost, 20, 'Gemini 3.8 Flash Medium = 20 credits');

    const cost35Lite = computeQuestionUsageCost({ model: 'gemini-3.5-flash-lite', thinkingLevel: 'medium' });
    assert.equal(cost35Lite.baseCost, 10, 'Gemini 3.5 Flash Lite Medium = 10 credits');

    // Custom override qua quotas.modelCredits
    const customQuotas = {
        modelCredits: {
            'gemini-3.8-flash': { high: 40, medium: 25 },
            'gemini-3.6-flash': { high: 35 }
        },
        geometryUsageMultiplier: 2.5
    };
    const customCost = computeQuestionUsageCost({ model: 'gemini-3.8-flash', thinkingLevel: 'high', hasGeometry: true }, customQuotas);
    assert.equal(customCost.baseCost, 40);
    assert.equal(customCost.totalCost, 100, '40 * 2.5 = 100 credits');

    // 2. Kiểm tra System Prompt bắt buộc nối đoạn thẳng mệnh đề chứng minh
    assert.ok(MASTER_ZERO_INTERPOLATION_PROMPT.includes('BẮT BUỘC NỐI ĐOẠN THẲNG TRONG MỌI CÂU HỎI & MỆNH ĐỀ CHỨNG MINH'));
    assert.ok(MASTER_ZERO_INTERPOLATION_PROMPT.includes('Segment(M,N)'));
    assert.ok(COMPACT_SGK_PROMPT.includes('NỐI ĐOẠN THẲNG MỆNH ĐỀ CHỨNG MINH'));
});

test('resolveGeometryDrawConfig & normalizeGeometryRawFields: supports canonical and UI alias fields cleanly', () => {
    const resolvedFromUiAliases = resolveGeometryDrawConfig({
        geometryDrawConfig: {
            geometryEnabled: false,
            modelAdmin: 'gemini-4-hydrogen',
            thinkingAdmin: 'xhigh',
            fallbackAdmin: 'gemini-3.8-flash',
            fallbackThinkingAdmin: 'high',
            promptDensity: 'compact_fast',
            fallbackStrategy: 'strict_api_only',
            decorationMode: 'minimal_clean',
            framingMode: 'balanced',
            cropMode: 'square_1_1',
            sgkFontMode: 'large',
            systemPrompt: 'CUSTOM_GEO_PROMPT_TEST'
        }
    });
    assert.equal(resolvedFromUiAliases.enabled, false);
    assert.equal(resolvedFromUiAliases.geoModelAdmin, 'gemini-4-hydrogen');
    assert.equal(resolvedFromUiAliases.geoThinkingAdmin, 'xhigh');
    assert.equal(resolvedFromUiAliases.geoFallbackAdmin, 'gemini-3.8-flash');
    assert.equal(resolvedFromUiAliases.geoFallbackThinkingAdmin, 'high');
    assert.equal(resolvedFromUiAliases.promptDensity, 'compact');
    assert.equal(resolvedFromUiAliases.fallbackStrategy, 'strict_single');
    assert.equal(resolvedFromUiAliases.decorationMode, 'minimal');
    assert.equal(resolvedFromUiAliases.framingMode, 'all_visible');
    assert.equal(resolvedFromUiAliases.cropMode, 'balanced');
    assert.equal(resolvedFromUiAliases.sgkFontMode, 'large');
    assert.equal(resolvedFromUiAliases.customSystemPrompt, 'CUSTOM_GEO_PROMPT_TEST');

    // Sandbox overrideConfig using UI aliases must override canonical keys in base geoCfg
    const baseCfg = resolveGeometryDrawConfig({});
    const merged = resolveGeometryDrawConfig({
        geometryDrawConfig: {
            ...baseCfg,
            ...normalizeGeometryRawFields({ modelAdmin: 'gemini-3.6-flash', promptDensity: 'compact_fast' })
        }
    });
    assert.equal(merged.geoModelAdmin, 'gemini-3.6-flash');
    assert.equal(merged.promptDensity, 'compact');
});

test('executeGeoGebraBlueprint: handles Vector, Translate and Ray-Circle Intersect for full 18-point parallelogram diagram', async () => {
    const { executeGeoGebraBlueprint } = await import('../../extension/features/geometryRenderer.js');
    const commands = [
        'A=(0,0)', 'B=(5,0)', 'D=(3.5,3)', 'v_ab=Vector(A,B)', 'C=Translate(D,v_ab)',
        's_ab=Segment(A,B)', 's_bc=Segment(B,C)', 's_cd=Segment(C,D)', 's_da=Segment(D,A)',
        's_ac=Segment(A,C)', 's_bd=Segment(B,D)', 'O=Intersect(s_ac,s_bd)',
        'l_bc=Line(B,C)', 'l_ah=PerpendicularLine(A,l_bc)', 'H=Intersect(l_ah,l_bc)',
        'l_cd=Line(C,D)', 'l_ak=PerpendicularLine(A,l_cd)', 'K=Intersect(l_ak,l_cd)',
        's_ah=Segment(A,H)', 's_ak=Segment(A,K)', 's_bh=Segment(B,H)', 's_dk=Segment(D,K)', 's_hk=Segment(H,K)',
        'M=Reflect(A,H)', 'N=Reflect(A,K)', 's_hm=Segment(H,M)', 's_kn=Segment(K,N)', 's_mn=Segment(M,N)',
        'l_he=PerpendicularLine(H,s_ac)', 'E=Intersect(l_he,s_da)', 'F=Intersect(l_he,l_cd)',
        's_hf=Segment(H,F)', 's_ce=Segment(C,E)',
        'l_bm=Line(B,M)', 'l_dn=Line(D,N)', 'I=Intersect(l_bm,l_dn)',
        's_bm=Segment(B,M)', 's_bi=Segment(B,I)', 's_dn=Segment(D,N)', 's_di=Segment(D,I)',
        'l_ai=Line(A,I)', 'P=Intersect(l_ai,l_bc)', 'Q=Intersect(l_ai,l_cd)',
        's_aq=Segment(A,Q)', 's_cq=Segment(C,Q)', 's_pd=Segment(P,D)', 's_qb=Segment(Q,B)',
        'v_ad=Vector(A,D)', 'P_ad=Translate(B,v_ad)', 'c_bs=Circle(B,P_ad)',
        'P_opp=Translate(B,v_ab)', 'r_bs=Ray(B,P_opp)', 'S=Intersect(c_bs,r_bs)',
        's_bs=Segment(B,S)', 's_sm=Segment(S,M)', 's_sn=Segment(S,N)',
        'G=TriangleCenter(S,M,N,2)', 'l_ag=Line(A,G)', 'l_hk=Line(H,K)', 'T=Intersect(l_ag,l_hk)',
        's_ag=Segment(A,G)', 'J=Midpoint(M,N)', 's_jo=Segment(J,O)', 's_oi=Segment(O,I)',
        's_vis_he_1=Segment(H,E)', 's_vis_ap_2=Segment(A,P)', 's_tick_M_J_3=Segment(M,J)', 's_tick_J_N_4=Segment(J,N)'
    ];
    const state = executeGeoGebraBlueprint({
        commands,
        hidden_objects: ['v_ab', 'v_ad', 'P_ad', 'P_opp', 'c_bs', 'r_bs', 'l_bc', 'l_ah', 'l_cd', 'l_ak', 'l_he', 'l_bm', 'l_dn', 'l_ai', 'l_ag', 'l_hk']
    });
    const expectedPoints = ['A', 'B', 'C', 'D', 'O', 'H', 'K', 'M', 'N', 'E', 'F', 'I', 'P', 'Q', 'S', 'G', 'T', 'J'];
    for (const ptName of expectedPoints) {
        assert.ok(state.points.has(ptName), `Thiếu điểm ${ptName}`);
    }
    const C = state.points.get('C');
    assert.ok(Math.abs(C.x - 8.5) < 1e-6 && Math.abs(C.y - 3) < 1e-6, 'C = Translate(D, v_ab) phải là (8.5, 3)');
    const S = state.points.get('S');
    const expectedSx = 5 + Math.hypot(3.5, 3);
    assert.ok(Math.abs(S.x - expectedSx) < 1e-6 && Math.abs(S.y) < 1e-6, 'S = Intersect(c_bs, r_bs) phải nằm trên tia đối của tia BA (x > 5)');
    assert.ok(state.segments.size >= 30, `Phải dựng đủ toàn bộ đoạn thẳng (hiện có ${state.segments.size})`);
});
