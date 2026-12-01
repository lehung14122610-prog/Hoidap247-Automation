/**
 * GEOAI UNIVERSAL GEOMETRY ENGINE v25.5 — SERVER MODULE
 * Kiến trúc 7 tầng chuẩn Sách Giáo Khoa (SGK) Toán học Việt Nam:
 *  - Stage 1: Payload Builder & Multi-Model Router (buildCleanPayloadForModel)
 *  - Stage 2: Resilient JSON / Broken-Stream Recovery (recoverJsonBlueprintFromText)
 *  - Stage 3: AST Normalizer, De-nesting Flattener, Rename Eliminator & DAG Topological Sort
 *  - Stage 4: Clause Completeness Healer & Auto-Segment Synthesizer
 *  - Stage 5: Pedagogical Symbol Compiler (Kho 15 lệnh @symbols + Kiểm duyệt giả thiết)
 *  - Local Deterministic Fallback (compileVietnameseGeometryLocally)
 */

import { resolveThinkingLevel } from './models.js';

export const MASTER_ZERO_INTERPOLATION_PROMPT = `Bạn là Chuyên gia Dựng hình GeoGebra Chuẩn Sách Giáo Khoa (SGK) Toán Học Việt Nam (v25.5).
Nhiệm vụ: Đọc đề toán hình học phẳng tiếng Việt và trả về DUY NHẤT 1 JSON object theo đúng thứ tự trường ("r" -> "l" -> "c" -> "s" -> "h"):
{
  "r": "Phân tích hệ trục tọa độ gốc VÀ kiểm kê đầy đủ từng điểm của tất cả các câu a), b), c), d)...",
  "l": ["Danh sách TẤT CẢ các điểm in hoa của đề bài ở mọi câu a, b, c, d (Liệt kê TRƯỚC khi viết lệnh c)"],
  "c": ["Danh sách lệnh GeoGebra TƯỜNG MINH 100% có tên biến ở vế trái, dựng đủ mọi điểm trong l"],
  "s": ["Danh sách lệnh kí hiệu SGK từ KHO 15 LỆNH @symbols"],
  "h": ["Danh sách biến phụ cần ẩn (Line, Ray, đường tròn phụ, điểm phụ)"]
}
### 1. QUY TẮC SỐ 1 — KIỂM KÊ MẢNG "l" TRƯỚC & QUÉT ĐỦ 100% CÁC CÂU a), b), c), d)
- Đọc kĩ từ chữ đầu tiên đến chữ cuối cùng của đề bài (bao gồm câu dẫn và mọi ý a, b, c, d, e).
- Liệt kê ngay toàn bộ các điểm in hoa xuất hiện trong đề bài vào mảng "l" (ví dụ: ["A", "B", "C", "H", "D", "K"]).
- Trong mảng "c", BẮT BUỘC phải dựng đầy đủ tất cả các điểm đã liệt kê trong "l" và nối đủ các đoạn thẳng Segment(...) thấy được giữa chúng. Tuyệt đối không dừng lại ở câu a hoặc câu b!
### 2. QUY TẮC SỐ 2 — CÚ PHÁP GEOGEBRA TƯỜNG MINH & CẤM LỒNG HÀM
- MỌI LỆNH TRONG "c" BẮT BUỘC CÓ DẠNG: TenBien=HamGeoGebra(ThamSo). Tọa độ viết trực tiếp: A=(0,0) (CẤM viết A=Point(0,0)).
- TUYỆT ĐỐI CẤM dùng Rename(...), SetValue(...), Delete(...), If(...) hoặc lồng hàm kiểu Intersect(PerpendicularLine(...), Line(...)).
- Chỉ sử dụng các hàm chuẩn GeoGebra: Segment, Line, Ray, Vector, Polygon, Circle, Incircle, Semicircle, Midpoint, Intersect, PerpendicularLine, PerpendicularBisector, AngleBisector, Tangent, Reflect, Rotate, Translate, Dilate, TriangleCenter, Centroid.
- Đường thẳng qua A vuông góc với d: dùng l_perp=PerpendicularLine(A,d) (chỉ truyền 2 tham số: điểm và đường).
- Đường thẳng qua A song song với d: dùng l_par=Line(A,d) (chỉ truyền 2 tham số: điểm và đường).
- Đường phân giác trong của góc CBD: BẮT BUỘC truyền 3 điểm l_bis=AngleBisector(C,B,D) với đỉnh góc B ở giữa (CẤM truyền 2 đoạn thẳng vào AngleBisector).
### 3. QUY TẮC SỐ 3 — TỌA ĐỘ KHỞI TẠO CHUẨN XÁC CHO TỪNG DẠNG HÌNH
- Tam giác nhọn ABC nội tiếp (O): Đặt A=(0.5,4), B=(-3,-1.5), C=(3.5,-1.5), O=TriangleCenter(A,B,C,3), c=Circle(O,A).
- Tam giác ABC vuông tại A (không cho góc): Đặt A=(0,0), B=(0,3), C=(4,0).
- Tam giác ABC vuông tại A có góc B = alpha và cạnh huyền BC = a:
  Ta có AB = a*cos(alpha), AC = a*sin(alpha). Đặt A=(0,0), B=(0, a*cos(alpha)), C=(a*sin(alpha), 0).
  Ví dụ: góc B = 60°, BC = 6 cm -> AB = 3, AC = 3*sqrt(3) ≈ 5.19615 -> Đặt A=(0,0), B=(0,3), C=(5.19615,0).
- Đường tròn (O) và điểm A/M nằm ngoài (O): Đặt O=(0,0), P_r=(3,0), c=Circle(O,P_r) (ẩn P_r), đặt điểm ngoài tại (-6.5,0) hoặc (0,6.5).
### 4. QUY TẮC SỐ 4 — BẢNG TRA CỨU CÁC CẤU TRÚC HÌNH HỌC DỄ NHẦM LẪN
1) "Trên tia đối của tia BA lấy điểm D sao cho DB = DC":
   - Vì DB = DC nên D thuộc đường trung trực của BC và thuộc đường thẳng AB:
     l_ab=Line(A,B), l_pb_bc=PerpendicularBisector(B,C), D=Intersect(l_ab,l_pb_bc).
   - BẮT BUỘC nối các đoạn thẳng thấy được: s_ad=Segment(A,D), s_cd=Segment(C,D).
2) "Từ A kẻ đường thẳng song song với phân giác góc CBD cắt CD tại K":
   - Bước 1: Dựng đường phân giác trong góc CBD: l_bis_cbd=AngleBisector(C,B,D).
   - Bước 2: Dựng đường thẳng qua A song song với l_bis_cbd: l_ak=Line(A,l_bis_cbd).
   - Bước 3: Dựng đường thẳng CD: l_cd=Line(C,D) và lấy giao điểm K=Intersect(l_ak,l_cd).
   - Bước 4: Nối đoạn thẳng thấy được s_ak=Segment(A,K), s_ck=Segment(C,K) để điểm K không bị lơ lửng!
3) "Chống mất nét khi ẩn đường phụ":
   - Mọi biến Line(...), Ray(...), PerpendicularLine(...), AngleBisector(...) đưa vào "h" sẽ bị ẩn. Do đó, mọi cạnh và đoạn nối giữa các điểm đề bài (như AB, AC, BC, AH, AD, BD, CD, AK, CK, DK...) BẮT BUỘC phải vẽ bằng Segment(...) và KHÔNG đưa Segment đó vào "h".
4) "BẮT BUỘC NỐI ĐOẠN THẲNG TRONG MỌI CÂU HỎI & MỆNH ĐỀ CHỨNG MINH (QUAN TRỌNG NHẤT)":
   - Đọc kỹ toàn bộ các mệnh đề câu hỏi, tính toán và chứng minh ở các ý a, b, c, d... (Ví dụ: "Chứng minh AH = MN", "AM.MB + AN.NC = AH^2", "Tính độ dài đoạn thẳng MN", "Chứng minh DE vuông góc với BC", v.v.).
   - BẤT KỲ CẶP ĐIỂM NÀO xuất hiện trong các mệnh đề, đẳng thức, hệ thức chứng minh (như MN, AH, AM, AN, MB, NC, DE, HK...), BẮT BUỘC bạn phải kiểm tra và sinh lệnh nối đoạn thẳng Segment(M,N) trong mảng "c" để hình vẽ xuất hiện đoạn thẳng đó!
   - TUYỆT ĐỐI KHÔNG để các điểm (như M, N) đứng cô lập một mình mà không có đoạn thẳng MN nối chúng lại! Nếu đề bài yêu cầu chứng minh AH = MN thì BẮT BUỘC trên hình phải có đoạn thẳng MN (s_mn=Segment(M,N)).
### 5. QUY TẮC SỐ 5 — KHO 15 LỆNH KÍ HIỆU TÙY CHỈNH ("s" / @symbols)
Chỉ ghi trong "s" những kí hiệu được nêu trong GIẢ THIẾT đề bài:
1. right_angle(P1, V, P2) : Góc vuông ⬜ tại đỉnh V (VD: right_angle(B,A,C), right_angle(A,H,B))
2. perp_lines(A, B, C, D, H) : AB ⊥ CD tại H
3. equal_seg(A, B, C, D, k) : Đánh dấu AB = CD (k = 1, 2, 3 vạch, VD: equal_seg(D,B,D,C,1))
4. midpoint_ticks(A, M, M, B, k) : Trung điểm M của AB
5. equal_ang(P1, V1, Q1, P2, V2, Q2, k) : Hai góc bằng nhau
6. angle_arc(P1, V, P2, k) : Cung góc thường tại đỉnh V
7. bisector_angles(P1, V, B, P2, k) : Tia phân giác VB của góc P1VP2
8. parallel_mark(A, B, C, D, k) : Mũi tên song song AB // CD
9. tangent_perp(M, A, O) : Tiếp tuyến MA vuông góc bán kính OA tại A
10. arc_mark(O, A, B, k) : Đánh dấu hai cung bằng nhau trên đường tròn tâm O
11. vector_arrow(A, B) : Vẽ mũi tên vector từ A đến B
12. dashed_seg(A, B) : Biến đoạn thẳng AB thành nét đứt (BẮT BUỘC cho các cạnh bị che khuất trong hình không gian 3D)
13. angle_label(P1, V, P2, "60°") : Ghi số đo góc (VD: angle_label(A,B,C,"60°"))
14. seg_label(A, B, "6 cm") : Ghi độ dài đoạn thẳng
15. line_label(d, "d") : Đặt tên đường thẳng thường d, m, xy
### 6. QUY TẮC SỐ 6 — DỰNG HÌNH HỌC KHÔNG GIAN 3D CHUẨN SGK (HÌNH HỌC 11 & 12)
Nguyên lý: Biểu diễn hình không gian bằng phép chiếu song song lên mặt phẳng 2D.
- Cạnh nhìn thấy: vẽ bằng nét liền Segment(...).
- Cạnh bị che khuất (cạnh đáy phía sau, trục khuất, cạnh bên sau): BẮT BUỘC đưa vào "s" bằng lệnh dashed_seg(P1, P2).
1) Hình chóp tam giác S.ABC (hoặc tứ diện ABCD):
   - Đáy ABC: A=(-0.5,0.5) (ở phía trong, khuất), B=(-3.5,-1.8), C=(3.5,-1.8). Đỉnh S=(0,4.5).
   - Nối đủ các cạnh: s_ab=Segment(A,B), s_ac=Segment(A,C), s_bc=Segment(B,C), s_sa=Segment(S,A), s_sb=Segment(S,B), s_sc=Segment(S,C).
   - Cạnh khuất nét đứt trong "s": dashed_seg(A,B), dashed_seg(A,C), dashed_seg(S,A).
   - Nếu SA ⊥ (ABC): Đặt A=(-1,0.2), S=(-1,4.5), B=(-3.5,-1.8), C=(3.5,-1.8). Cạnh khuất: dashed_seg(S,A), dashed_seg(A,B), dashed_seg(A,C).
2) Hình chóp tứ giác S.ABCD:
   - Đáy ABCD là hình bình hành: A=(-1.5,0.5) (khuất), B=(-3.5,-1.8), C=(1.5,-1.8), D=(3.5,0.5).
   - Cạnh khuất ở đáy trong "s": dashed_seg(A,B), dashed_seg(A,D).
   - Nếu SA ⊥ đáy: Đặt S=(-1.5,4.5), thêm dashed_seg(S,A) vào "s".
   - Nếu chóp đều S.ABCD: O=Midpoint(A,C), S=(0,4.5), đường cao SO nét đứt: dashed_seg(S,O), dashed_seg(A,C), dashed_seg(B,D).
3) Hình lăng trụ tam giác ABC.A'B'C':
   - Đáy dưới ABC: A=(-1,-0.5), B=(-3,-2), C=(2.5,-2).
   - Đáy trên A'B'C' (tịnh tiến lên): A'=(-1,3.5), B'=(-3,2), C'=(2.5,2).
   - Cạnh khuất trong "s": dashed_seg(A,C), dashed_seg(A,A').
4) Hình hộp chữ nhật / Hình lập phương ABCD.A'B'C'D':
   - Đáy dưới ABCD: A=(-1.5,-0.5), B=(-3.5,-2.5), C=(1.5,-2.5), D=(3.5,-0.5).
   - Đáy trên A'B'C'D': A'=(-1.5,3.5), B'=(-3.5,1.5), C'=(1.5,1.5), D'=(3.5,3.5).
   - Cạnh khuất trong "s": dashed_seg(A,B), dashed_seg(A,D), dashed_seg(A,A').`;

export const COMPACT_SGK_PROMPT = `Bạn là Chuyên gia Dựng hình GeoGebra Chuẩn Sách Giáo Khoa Toán Học Việt Nam (v25.5).
Trả về DUY NHẤT 1 JSON object hợp lệ (KHÔNG giải toán, KHÔNG markdown bên ngoài JSON), bắt buộc liệt kê "l" TRƯỚC "c":
{"r":"Phân tích tọa độ cơ sở + Kiểm kê đủ các điểm câu a, b, c, d","l":["Tất cả điểm đề bài ở mọi câu a,b,c,d"],"c":["Lệnh GeoGebra tường minh"],"s":["Kí hiệu từ kho 15 lệnh @symbols"],"h":["Đối tượng phụ cần ẩn"]}
QUY TẮC BẮT BUỘC:
1. KIỂM KÊ "l" TRƯỚC KHI VIẾT "c": Đọc hết đề bài (câu gốc và mọi ý a, b, c, d), liệt kê TẤT CẢ các điểm in hoa vào mảng "l" trước, sau đó BẮT BUỘC dựng đủ 100% các điểm đó trong "c".
2. CẤM lồng hàm và CẤM dùng Rename(), SetValue(), If(), Point(x,y). Tọa độ điểm viết trực tiếp: A=(0,0). Mọi lệnh phải gán tên biến: Var=Command(...).
3. HÌNH KHÔNG GIAN 3D: Biểu diễn bằng phép chiếu song song. Mọi cạnh bị che khuất (đáy trong, trục sau, cạnh bên khuất) BẮT BUỘC khai báo trong "s" bằng dashed_seg(A,B).
   - Chóp S.ABC: A=(-0.5,0.5), B=(-3.5,-1.8), C=(3.5,-1.8), S=(0,4.5), nét đứt dashed_seg(A,B), dashed_seg(A,C), dashed_seg(S,A).
   - Chóp S.ABCD: A=(-1.5,0.5), B=(-3.5,-1.8), C=(1.5,-1.8), D=(3.5,0.5), nét đứt đáy dashed_seg(A,B), dashed_seg(A,D).
   - Lăng trụ / Hình hộp: Các cạnh đáy sau và cạnh bên sau BẮT BUỘC dùng dashed_seg(...).
4. Tam giác vuông tại A có góc B=alpha, cạnh huyền BC=a -> Đặt A=(0,0), B=(0, a*cos(alpha)), C=(a*sin(alpha), 0). (VD: B=60°, BC=6 -> A=(0,0), B=(0,3), C=(5.19615,0)).
5. Mọi đường thẳng phụ đưa vào "h" sẽ bị ẩn, nên BẮT BUỘC phải nối thêm Segment(...) thấy được cho mọi cạnh và đoạn thẳng đi qua giao điểm mới.
6. NỐI ĐOẠN THẲNG MỆNH ĐỀ CHỨNG MINH: Mọi cặp điểm xuất hiện trong câu hỏi tính toán/chứng minh (ví dụ: 'Chứng minh AH = MN' -> BẮT BUỘC có Segment(M,N)) phải được vẽ đầy đủ, cấm để điểm cô lập.`;

export const DEFAULT_GEOMETRY_DRAW_CONFIG = {
    enabled: true,
    stripTriggerToken: true,
    insertPosition: 'top',       // 'top' | 'bottom' | 'attachment'
    allowedGroup: 'all',         // 'all' | 'pro_only' | 'staff_only'

    // 1. Free User routing
    geoModelFree: 'gemini-3.5-flash-lite',
    geoThinkingFree: 'medium',
    geoFallbackFree: 'gemini-3.1-flash-lite',
    geoFallbackThinkingFree: 'medium',

    // 2. Pro User (Standard / Advanced) routing
    geoModelPro: 'gemini-3.6-flash',
    geoThinkingPro: 'medium',
    geoFallbackPro: 'gemini-3.5-flash-lite',
    geoFallbackThinkingPro: 'high',

    // 3. Pro Reasoning Advance routing
    geoModelReasoning: 'gemini-3.8-flash',
    geoThinkingReasoning: 'high',
    geoFallbackReasoning: 'gemini-3.6-flash',
    geoFallbackThinkingReasoning: 'high',

    // 4. Contributor & Admin routing
    geoModelAdmin: 'gemini-3.8-flash',
    geoThinkingAdmin: 'high',
    geoFallbackAdmin: 'gemini-3.6-flash',
    geoFallbackThinkingAdmin: 'medium',

    // 5. Core Engine v25.5 & Generation Parameters
    promptDensity: 'full',       // 'full' | 'compact'
    fallbackStrategy: 'full_heal', // 'full_heal' | 'api_failover' | 'strict_single'
    temperature: 0.1,
    topP: 0.85,
    maxOutputTokens: 24576,
    timeoutSec: 45,

    // 6. SGK Vector Compositor & 360° Label Repulsion
    decorationMode: 'auto',      // 'auto' | 'minimal' | 'full'
    framingMode: 'labeled',      // 'labeled' | 'all_visible'
    cropMode: 'smart_tight',     // 'smart_tight' | 'balanced' | 'full_canvas'
    expScale: 2,                 // 2 | 3 | 1
    sgkFontMode: 'medium',       // 'compact' | 'medium' | 'large'
    arcSizePx: 14,               // 9..24
    paddingPercent: 12,          // 6..26
    sgkVectorSerif: true,
    showAuxLines: false,
    expTransparent: false,

    // 7. Custom System Prompt override
    customSystemPrompt: MASTER_ZERO_INTERPOLATION_PROMPT
};

/** Chuẩn hóa alias trường cấu hình giữa Admin UI cũ/mới và khóa canonical của Worker. */
export function normalizeGeometryRawFields(raw = {}) {
    if (!raw || typeof raw !== 'object') return {};
    const out = { ...raw };
    const aliasPairs = [
        ['enabled', 'geometryEnabled'],
        ['geoModelFree', 'modelFree'],
        ['geoThinkingFree', 'thinkingFree'],
        ['geoFallbackFree', 'fallbackFree'],
        ['geoFallbackThinkingFree', 'fallbackThinkingFree'],
        ['geoModelPro', 'modelPro'],
        ['geoThinkingPro', 'thinkingPro'],
        ['geoFallbackPro', 'fallbackPro'],
        ['geoFallbackThinkingPro', 'fallbackThinkingPro'],
        ['geoModelReasoning', 'modelReasoning'],
        ['geoThinkingReasoning', 'thinkingReasoning'],
        ['geoFallbackReasoning', 'fallbackReasoning'],
        ['geoFallbackThinkingReasoning', 'fallbackThinkingReasoning'],
        ['geoModelAdmin', 'modelAdmin'],
        ['geoThinkingAdmin', 'thinkingAdmin'],
        ['geoFallbackAdmin', 'fallbackAdmin'],
        ['geoFallbackThinkingAdmin', 'fallbackThinkingAdmin'],
        ['customSystemPrompt', 'systemPrompt']
    ];
    for (const [canonical, legacy] of aliasPairs) {
        if (out[canonical] === undefined && out[legacy] !== undefined) {
            out[canonical] = out[legacy];
        }
    }
    return out;
}

/**
 * Chuẩn hóa cấu hình vẽ hình từ Firestore config/main.
 */
export function resolveGeometryDrawConfig(config = {}) {
    const rawInput = (config && typeof config.geometryDrawConfig === 'object' && config.geometryDrawConfig)
        ? config.geometryDrawConfig
        : {};
    const raw = normalizeGeometryRawFields(rawInput);
    const aiCfg = (config && typeof config.aiModelConfig === 'object' && config.aiModelConfig)
        ? config.aiModelConfig
        : {};

    const normPromptDensity = (raw.promptDensity === 'compact' || raw.promptDensity === 'compact_fast') ? 'compact' : 'full';
    const normFallbackStrategy = (raw.fallbackStrategy === 'strict_single' || raw.fallbackStrategy === 'strict_api_only')
        ? 'strict_single'
        : ((raw.fallbackStrategy === 'api_failover' || raw.fallbackStrategy === 'retry_compact') ? 'api_failover' : 'full_heal');
    const normDecorationMode = (raw.decorationMode === 'minimal' || raw.decorationMode === 'minimal_clean')
        ? 'minimal'
        : ((raw.decorationMode === 'full' || raw.decorationMode === 'full_visual') ? 'full' : 'auto');
    const normFramingMode = (raw.framingMode === 'all_visible' || raw.framingMode === 'balanced') ? 'all_visible' : 'labeled';
    const normCropMode = (raw.cropMode === 'balanced' || raw.cropMode === 'square_1_1')
        ? 'balanced'
        : ((raw.cropMode === 'full_canvas' || raw.cropMode === 'landscape_4_3') ? 'full_canvas' : 'smart_tight');
    const normFontMode = raw.sgkFontMode === 'large'
        ? 'large'
        : (raw.sgkFontMode === 'compact' ? 'compact' : 'medium');

    return {
        ...DEFAULT_GEOMETRY_DRAW_CONFIG,
        ...raw,
        enabled: raw.enabled !== undefined ? Boolean(raw.enabled) : DEFAULT_GEOMETRY_DRAW_CONFIG.enabled,
        stripTriggerToken: raw.stripTriggerToken !== undefined ? Boolean(raw.stripTriggerToken) : true,
        insertPosition: ['top', 'bottom', 'attachment'].includes(raw.insertPosition) ? raw.insertPosition : 'top',
        allowedGroup: ['all', 'pro_only', 'staff_only'].includes(raw.allowedGroup) ? raw.allowedGroup : 'all',
        geoModelAdmin: raw.geoModelAdmin || aiCfg.proReasoning || aiCfg.proStandard || DEFAULT_GEOMETRY_DRAW_CONFIG.geoModelAdmin,
        geoThinkingAdmin: raw.geoThinkingAdmin || DEFAULT_GEOMETRY_DRAW_CONFIG.geoThinkingAdmin,
        geoFallbackAdmin: raw.geoFallbackAdmin || aiCfg.proStandard || aiCfg.fallback || DEFAULT_GEOMETRY_DRAW_CONFIG.geoFallbackAdmin,
        geoFallbackThinkingAdmin: raw.geoFallbackThinkingAdmin || DEFAULT_GEOMETRY_DRAW_CONFIG.geoFallbackThinkingAdmin,
        geoModelReasoning: raw.geoModelReasoning || aiCfg.proReasoning || DEFAULT_GEOMETRY_DRAW_CONFIG.geoModelReasoning,
        geoThinkingReasoning: raw.geoThinkingReasoning || DEFAULT_GEOMETRY_DRAW_CONFIG.geoThinkingReasoning,
        geoFallbackReasoning: raw.geoFallbackReasoning || aiCfg.proStandard || aiCfg.fallback || DEFAULT_GEOMETRY_DRAW_CONFIG.geoFallbackReasoning,
        geoFallbackThinkingReasoning: raw.geoFallbackThinkingReasoning || DEFAULT_GEOMETRY_DRAW_CONFIG.geoFallbackThinkingReasoning,
        geoModelPro: raw.geoModelPro || aiCfg.proStandard || DEFAULT_GEOMETRY_DRAW_CONFIG.geoModelPro,
        geoThinkingPro: raw.geoThinkingPro || DEFAULT_GEOMETRY_DRAW_CONFIG.geoThinkingPro,
        geoFallbackPro: raw.geoFallbackPro || aiCfg.proStandardFallback || aiCfg.freeStandard || DEFAULT_GEOMETRY_DRAW_CONFIG.geoFallbackPro,
        geoFallbackThinkingPro: raw.geoFallbackThinkingPro || DEFAULT_GEOMETRY_DRAW_CONFIG.geoFallbackThinkingPro,
        geoModelFree: raw.geoModelFree || aiCfg.freeStandard || DEFAULT_GEOMETRY_DRAW_CONFIG.geoModelFree,
        geoThinkingFree: raw.geoThinkingFree || DEFAULT_GEOMETRY_DRAW_CONFIG.geoThinkingFree,
        geoFallbackFree: raw.geoFallbackFree || aiCfg.freeStandardFallback || DEFAULT_GEOMETRY_DRAW_CONFIG.geoFallbackFree,
        geoFallbackThinkingFree: raw.geoFallbackThinkingFree || DEFAULT_GEOMETRY_DRAW_CONFIG.geoFallbackThinkingFree,
        promptDensity: normPromptDensity,
        fallbackStrategy: normFallbackStrategy,
        temperature: Number.isFinite(Number(raw.temperature)) ? Math.max(0, Math.min(1, Number(raw.temperature))) : 0.1,
        topP: Number.isFinite(Number(raw.topP)) ? Math.max(0.1, Math.min(1, Number(raw.topP))) : 0.85,
        maxOutputTokens: Number.isFinite(Number(raw.maxOutputTokens)) ? Math.max(2048, Math.min(65536, Number(raw.maxOutputTokens))) : 24576,
        timeoutSec: Number.isFinite(Number(raw.timeoutSec)) ? Math.max(15, Math.min(180, Number(raw.timeoutSec))) : 45,
        decorationMode: normDecorationMode,
        framingMode: normFramingMode,
        cropMode: normCropMode,
        expScale: [1, 2, 3].includes(Number(raw.expScale)) ? Number(raw.expScale) : 2,
        sgkFontMode: normFontMode,
        arcSizePx: Number.isFinite(Number(raw.arcSizePx)) ? Math.max(9, Math.min(24, Number(raw.arcSizePx))) : 14,
        paddingPercent: Number.isFinite(Number(raw.paddingPercent)) ? Math.max(6, Math.min(26, Number(raw.paddingPercent))) : 12,
        sgkVectorSerif: raw.sgkVectorSerif !== undefined ? Boolean(raw.sgkVectorSerif) : true,
        showAuxLines: Boolean(raw.showAuxLines),
        expTransparent: Boolean(raw.expTransparent),
        customSystemPrompt: (typeof raw.customSystemPrompt === 'string' && raw.customSystemPrompt.trim())
            ? raw.customSystemPrompt.trim()
            : MASTER_ZERO_INTERPOLATION_PROMPT
    };
}

/**
 * Chiếu cấu hình an toàn cho Client (Extension / Web):
 * TUYỆT ĐỐI KHÔNG để lộ tên model hay system prompt cho user thường.
 */
export function projectGeometryConfigForClient(config = {}) {
    const resolved = resolveGeometryDrawConfig(config);
    return {
        enabled: resolved.enabled,
        stripTriggerToken: resolved.stripTriggerToken,
        insertPosition: resolved.insertPosition,
        allowedGroup: resolved.allowedGroup,
        label: 'AI Vẽ Hình (Beta)',
        renderConfig: {
            decorationMode: resolved.decorationMode,
            framingMode: resolved.framingMode,
            cropMode: resolved.cropMode,
            expScale: resolved.expScale,
            sgkFontMode: resolved.sgkFontMode,
            arcSizePx: resolved.arcSizePx,
            paddingPercent: resolved.paddingPercent,
            sgkVectorSerif: resolved.sgkVectorSerif,
            showAuxLines: resolved.showAuxLines,
            expTransparent: resolved.expTransparent
        }
    };
}

/**
 * Xây dựng chuỗi failover model vẽ hình theo cấp bậc User.
 */
export function resolveGeometryModelChain(geoCfg, userTier = 'free', customModels = []) {
    let primaryModel = geoCfg.geoModelFree;
    let primaryThinking = geoCfg.geoThinkingFree;
    let fallbackModel = geoCfg.geoFallbackFree;
    let fallbackThinking = geoCfg.geoFallbackThinkingFree;

    if (userTier === 'admin' || userTier === 'staff') {
        primaryModel = geoCfg.geoModelAdmin || 'gemini-3.8-flash';
        primaryThinking = geoCfg.geoThinkingAdmin || 'high';
        fallbackModel = geoCfg.geoFallbackAdmin || 'gemini-3.6-flash';
        fallbackThinking = geoCfg.geoFallbackThinkingAdmin || 'medium';
    } else if (userTier === 'reasoning') {
        primaryModel = geoCfg.geoModelReasoning || 'gemini-3.8-flash';
        primaryThinking = geoCfg.geoThinkingReasoning || 'high';
        fallbackModel = geoCfg.geoFallbackReasoning || 'gemini-3.6-flash';
        fallbackThinking = geoCfg.geoFallbackThinkingReasoning || 'high';
    } else if (userTier === 'pro') {
        primaryModel = geoCfg.geoModelPro || 'gemini-3.6-flash';
        primaryThinking = geoCfg.geoThinkingPro || 'medium';
        fallbackModel = geoCfg.geoFallbackPro || 'gemini-3.5-flash-lite';
        fallbackThinking = geoCfg.geoFallbackThinkingPro || 'high';
    }

    const chain = [];
    const pushSlot = (model, thinking) => {
        if (!model) return;
        const normThink = resolveThinkingLevel(thinking || 'medium', model, customModels);
        if (!chain.some(s => s.model === model)) {
            chain.push({ model, thinkingLevel: normThink });
        }
    };

    pushSlot(primaryModel, primaryThinking);
    if (geoCfg.fallbackStrategy !== 'strict_single') {
        pushSlot(fallbackModel, fallbackThinking);
        // Thêm dự phòng cuối cùng nếu cả 2 trùng nhau
        pushSlot('gemini-3.5-flash-lite', 'medium');
    }
    return chain.slice(0, 3);
}

/**
 * TẦNG 1: BỘ TẠO PAYLOAD CHUẨN GOOGLE AI & THÍCH ỨNG ĐA MÔ HÌNH (buildCleanPayloadForModel)
 */
export function buildCleanPayloadForModel(opts) {
    const modelId = String(opts.modelId || 'gemini-3.5-flash-lite');
    const mLow = modelId.toLowerCase();
    const isGemma = mLow.includes('gemma');
    const isLite = mLow.includes('lite');
    const rawLevel = String(opts.thinkingLevel || 'medium').toUpperCase();

    // Tự động nâng cấp mức suy luận tối thiểu cho dòng Lite lên MEDIUM để không bỏ sót câu c, d
    const validLevel = isGemma
        ? (rawLevel === 'MINIMAL' ? 'MINIMAL' : 'HIGH')
        : (isLite && (rawLevel === 'LOW' || rawLevel === 'MINIMAL'))
            ? 'MEDIUM'
            : (rawLevel === 'XHIGH'
        ? (mLow.includes('hydrogen') ? 'XHIGH' : 'HIGH')
        : rawLevel === 'HIGH' ? 'HIGH' : rawLevel === 'MEDIUM' ? 'MEDIUM' : rawLevel === 'MINIMAL' ? 'MINIMAL' : 'LOW');

    const generationConfig = {
        temperature: Number.isFinite(opts.temperature) ? opts.temperature : 0.1,
        topP: Number.isFinite(opts.topP) ? opts.topP : 0.85,
        maxOutputTokens: Number.isFinite(opts.maxOutputTokens) ? Math.max(2048, Math.min(opts.maxOutputTokens, 65536)) : 16384,
        responseMimeType: 'application/json'
    };

    if (!isGemma) {
        generationConfig.responseSchema = {
            type: 'OBJECT',
            properties: {
                r: { type: 'STRING', description: 'Phân tích hệ trục tọa độ cơ sở và kiểm kê đầy đủ các câu a, b, c, d' },
                l: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Danh sách TẤT CẢ các điểm in hoa xuất hiện trong mọi câu a, b, c, d của đề bài' },
                c: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Danh sách lệnh GeoGebra tường minh Var=Command(...) dựng đủ mọi điểm trong l và nối đủ Segment' },
                s: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Danh sách kí hiệu SGK từ kho 15 lệnh @symbols' },
                h: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Danh sách biến phụ cần ẩn (Line, Ray, đường tròn phụ)' }
            },
            required: ['r', 'l', 'c', 's', 'h'],
            propertyOrdering: ['r', 'l', 'c', 's', 'h']
        };
    }

    if (!opts.omitThinkingConfig) {
        if (mLow.includes('2.5-flash')) {
            generationConfig.thinkingConfig = {
                thinkingBudget: validLevel === 'HIGH' ? 4096 : 2048
            };
        } else {
            generationConfig.thinkingConfig = {
                thinkingLevel: validLevel.toLowerCase()
            };
        }
    }

    return {
        systemInstruction: { parts: [{ text: opts.systemPrompt || MASTER_ZERO_INTERPOLATION_PROMPT }] },
        contents: [{ role: 'user', parts: [{ text: String(opts.problemText || '').trim() }] }],
        generationConfig
    };
}

/**
 * TẦNG 2: KHÔI PHỤC JSON BLUEPRINT TỪ VĂN BẢN PHẢN HỒI HOẶC STREAM BỊ NGẮT GIỮA CHỪNG
 */
export function recoverJsonBlueprintFromText(rawText) {
    if (!rawText || typeof rawText !== 'string') return null;
    let cleaned = rawText
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/<thought>[\s\S]*?<\/thought>/gi, '')
        .trim();

    // Bóc khối ```json ... ``` nếu có
    const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch && fenceMatch[1]) {
        cleaned = fenceMatch[1].trim();
    }

    const firstBrace = cleaned.indexOf('{');
    if (firstBrace >= 0) {
        const lastBrace = cleaned.lastIndexOf('}');
        const candidate = lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned.slice(firstBrace);
        try {
            return JSON.parse(candidate);
        } catch (_) {
            // Thử đóng ngoặc tự động nếu JSON bị ngắt giữa chừng
            try {
                let repaired = candidate.replace(/,\s*$/, '');
                const openBrackets = (repaired.match(/\[/g) || []).length - (repaired.match(/\]/g) || []).length;
                const openBraces = (repaired.match(/\{/g) || []).length - (repaired.match(/\}/g) || []).length;
                if ((repaired.match(/"/g) || []).length % 2 === 1) repaired += '"';
                for (let i = 0; i < openBrackets; i++) repaired += ']';
                for (let i = 0; i < openBraces; i++) repaired += '}';
                return JSON.parse(repaired);
            } catch (_2) { }
        }
    }

    // Fallback: Quét trực tiếp các dòng lệnh GeoGebra Var=Func(...) nếu model trả về plain text
    const lines = cleaned.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const cmds = lines.filter(l => /^[A-Za-z0-9_']+\s*=\s*(?:\([-+]?\d|[A-Za-z]+\()/.test(l));
    if (cmds.length >= 2) {
        return {
            r: 'Khôi phục tự động từ luồng lệnh GeoGebra.',
            l: [],
            c: cmds,
            s: [],
            h: []
        };
    }
    return null;
}

/**
 * Tách tham số cấp 1 bên trong dấu ngoặc đơn mà không cắt nhầm dấu phẩy trong ngoặc lồng nhau.
 */
export function splitTopLevelArgs(str) {
    const res = [];
    let cur = '';
    let depth = 0;
    let inQ = false;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if ((ch === '"' || ch === "'") && s[i - 1] !== '\\') inQ = !inQ;
        if (!inQ) {
            if (ch === '(' || ch === '[') depth++;
            else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
            else if (ch === ',' && depth === 0) {
                res.push(cur.trim());
                cur = '';
                continue;
            }
        }
        cur += ch;
    }
    if (cur.trim()) res.push(cur.trim());
    return res;
}

/**
 * Rút trích toàn bộ các điểm in hoa xuất hiện trong đề toán tiếng Việt.
 */
export function extractProblemCapitalPoints(problemText) {
    if (!problemText) return [];
    const cleaned = String(problemText).replace(
        /\b(?:Cho|Tam|Giác|Đường|Tròn|Hình|Vuông|Thang|Cân|Nhọn|Tù|Điểm|Đoạn|Thẳng|Tia|Góc|Cung|Tính|Chứng|Minh|Gọi|Lần|Lượt|Kẻ|Qua|Cắt|Tại|Trên|Nửa|Tiếp|Tuyến|Cát|Trung|Trực|Tâm|Phân|Bàng|Nội|Ngoại|Độ|Cm|Dm|Mm|Biết|Rằng|Sao|Từ|Vẽ|Lấy|Với|Các|Hai|Ba|Bốn|Một|Trong|Ngoài|Thuộc|Không|Hãy|Câu|Bài|Chóp|Tứ|Diện|Lăng|Trụ|Hộp|Nón|Cầu)\b/gi,
        ' '
    );
    const matches = cleaned.match(/[A-Z](?:'|_\d+)?/g) || [];
    const set = new Set();
    const banned = new Set(['CM', 'DM', 'MM', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'SGK', 'THCS', 'THPT']);
    matches.forEach((p) => {
        if (!banned.has(p)) set.add(p);
    });
    return Array.from(set);
}

/**
 * Kiểm duyệt các loại kí hiệu được phép hiển thị dựa trên giả thiết đề bài.
 */
export function extractPermittedDecorationsFromProblem(problemText) {
    const t = String(problemText || '').toLowerCase();
    const is3D = /chóp|tứ\s*diện|lăng\s*trụ|hình\s*hộp|lập\s*phương|hình\s*nón|hình\s*trụ|hình\s*cầu|mặt\s*phẳng|không\s*gian|\(p\)|\(q\)|\(abc\)|s\.abc|s\.abcd/i.test(t);
    return {
        allowRightAngles: /vuông|đường cao|trực tâm|tiếp tuyến|tiếp điểm|đường kính|hình chữ nhật|hình vuông|hình chiếu|⊥|90\s*°|90\s*độ/.test(t),
        allowEqualSegments: /cân|đều|trung điểm|trung tuyến|trung trực|hình vuông|hình thoi|hình bình hành|bằng nhau|tiếp tuyến|[a-z]{2}\s*=\s*[a-z]{2}/.test(t),
        allowEqualAngles: /phân giác|cân|đều|góc.*bằng|tia phân giác/.test(t),
        allowParallelMarks: /song song|hình thang|hình bình hành|hình chữ nhật|hình vuông|hình thoi|\/\//.test(t),
        allowDashedSegments: true, // Hình học không gian 3D luôn cần nét đứt cho cạnh che khuất
        is3D
    };
}

/**
 * TẦNG 3, 4, 5: BỘ BIÊN DỊCH & TỰ CHỮA LỖI HÌNH HỌC TRUNG TÂM
 * (AST Normalizer + De-nesting + DAG Topological Sort + Clause Healer + Auto-Segment Synthesizer + 15 @symbols)
 */
export function sanitizeAndHealBlueprint(raw, problemText = '', decorationMode = 'auto') {
    if (!raw || typeof raw !== 'object') return null;
    const reasoning = raw.r || raw.reasoning || 'Đã phân tích và dựng hình theo đúng giả thiết đề bài.';
    const rawCommands = Array.isArray(raw.c) ? raw.c : Array.isArray(raw.commands) ? raw.commands : [];
    const rawSymbols = Array.isArray(raw.s) ? raw.s : Array.isArray(raw.symbols) ? raw.symbols : [];
    const rawHidden = Array.isArray(raw.h) ? raw.h : Array.isArray(raw.hidden_objects) ? raw.hidden_objects : [];
    const rawLabels = Array.isArray(raw.l) ? raw.l : Array.isArray(raw.labeled_points) ? raw.labeled_points : [];
    const rawLineLabels = Array.isArray(raw.ll) ? raw.ll : Array.isArray(raw.line_labels) ? raw.line_labels : [];
    const rawAngleLabels = Array.isArray(raw.al) ? raw.al : Array.isArray(raw.angle_labels) ? raw.angle_labels : [];
    const healNotes = [];

    const hiddenSet = new Set(rawHidden.map((s) => String(s).trim()).filter(Boolean));
    const labeledSet = new Set(rawLabels.map((s) => String(s).trim()).filter(Boolean));
    const symbolsList = rawSymbols.map((s) => String(s).trim()).filter((s) => s && s.toLowerCase() !== 'none');

    const exprToVarMap = new Map();
    const flattenedCmds = [];
    let autoVarIdx = 1;
    const normExpr = (s) => String(s).replace(/\s+/g, '');

    // 1. Chuẩn hóa cú pháp lệch của các model Lite (Point(x,y), PerpendicularLine 3 tham số, ParallelLine...)
    const normalizeLiteSyntax = (expr) => {
        let e = String(expr || '')
            .trim()
            .replace(/^Point\s*\(\s*([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)\s*\)$/i, '($1,$2)')
            .replace(/^(?:ParallelLine|Parallel)\s*\(/i, 'Line(')
            .replace(/^(?:Perpendicular|OrthogonalLine)\s*\(/i, 'PerpendicularLine(')
            .replace(/^Bisector\s*\(/i, 'AngleBisector(')
            .replace(/^MidpointMark\s*\(/i, 'Midpoint(')
            .replace(/^Intersection\s*\(/i, 'Intersect(');
        const fnM = e.match(/^([A-Za-z]+)\((.*)\)$/);
        if (fnM) {
            const fn = fnM[1];
            const args = splitTopLevelArgs(fnM[2]);
            if (
                (fn.toLowerCase() === 'perpendicularline' || fn.toLowerCase() === 'line') &&
                args.length === 3 &&
                /^[A-Z]/.test(args[0]) &&
                /^[A-Z]/.test(args[1]) &&
                /^[A-Z]/.test(args[2])
            ) {
                e = `${fn}(${args[0]},Line(${args[1]},${args[2]}))`;
                healNotes.push(`Chuẩn hóa ${fn}(3 điểm) -> ${e}`);
            }
        }
        return e;
    };

    // 2. Phẳng hóa biểu thức lồng nhau (AST De-nesting)
    const flattenNestedExpr = (expr, preferredVarName) => {
        const trimmed = normalizeLiteSyntax(expr);
        const fnMatch = trimmed.match(/^([A-Za-z]+)\((.*)\)$/);
        if (!fnMatch) return trimmed;
        const fnName = fnMatch[1];
        const args = splitTopLevelArgs(fnMatch[2]).map((arg) => {
            if (/^[A-Za-z]+\(.*\)$/.test(arg.trim())) return flattenNestedExpr(arg.trim());
            return arg.trim();
        });
        const rebuilt = `${fnName}(${args.join(',')})`;
        const key = normExpr(rebuilt);
        if (exprToVarMap.has(key)) {
            const existingVar = exprToVarMap.get(key);
            if (preferredVarName && preferredVarName !== existingVar) {
                for (let i = 0; i < flattenedCmds.length; i++) {
                    if (flattenedCmds[i].startsWith(`${existingVar}=`)) {
                        flattenedCmds[i] = `${preferredVarName}=${rebuilt}`;
                    }
                }
                exprToVarMap.set(key, preferredVarName);
                if (/^[A-Z](?:'|_\d+)?$/.test(preferredVarName)) {
                    hiddenSet.delete(existingVar);
                    labeledSet.add(preferredVarName);
                }
                return preferredVarName;
            }
            return existingVar;
        }
        const varName = preferredVarName || `aux_${fnName.toLowerCase()}_${autoVarIdx++}`;
        if (!preferredVarName) hiddenSet.add(varName);
        exprToVarMap.set(key, varName);
        flattenedCmds.push(`${varName}=${rebuilt}`);
        return varName;
    };

    for (const rawLine of rawCommands) {
        const line = String(rawLine).trim();
        if (!line || line.startsWith('#') || line.startsWith('//')) continue;
        if (line.toLowerCase().startsWith('@symbols:')) {
            splitTopLevelArgs(line.slice(9)).forEach((sym) => {
                if (sym) symbolsList.push(sym);
            });
            continue;
        }
        const renameMatch = line.match(/^Rename\s*\(\s*(.+)\s*,\s*["']?([A-Za-z0-9_']+)["']?\s*\)$/i);
        if (renameMatch) {
            const targetExpr = renameMatch[1].trim();
            const newVar = renameMatch[2].trim();
            flattenNestedExpr(targetExpr, newVar);
            if (/^[A-Z](?:'|_\d+)?$/.test(newVar)) {
                hiddenSet.delete(newVar);
                labeledSet.add(newVar);
            }
            healNotes.push(`Khử lệnh Rename(..., ${newVar}) -> Gán trực tiếp ${newVar}=...`);
            continue;
        }
        const assignMatch = line.match(/^([A-Za-z0-9_']+)\s*=\s*(.+)$/);
        if (assignMatch) {
            const lhs = assignMatch[1].trim();
            const rhs = normalizeLiteSyntax(assignMatch[2].trim());
            if (/^\(\s*[-+]?\d/.test(rhs)) {
                flattenedCmds.push(`${lhs}=${rhs}`);
                exprToVarMap.set(normExpr(rhs), lhs);
            } else {
                flattenNestedExpr(rhs, lhs);
            }
            if (/^[A-Z](?:'|_\d+)?$/.test(lhs) && !lhs.startsWith('P_')) labeledSet.add(lhs);
            continue;
        }
        if (/^[A-Za-z]+\(.*\)$/.test(line)) {
            const fn = line.slice(0, line.indexOf('(')).toLowerCase();
            if (['segment', 'polygon', 'incircle', 'semicircle'].includes(fn)) {
                const vName = `s_auto_${autoVarIdx++}`;
                flattenNestedExpr(line, vName);
                hiddenSet.delete(vName);
            } else {
                flattenNestedExpr(line);
            }
        }
    }

    // 3. Khử trùng lặp LHS & Chuẩn hóa AngleBisector 2 đoạn thẳng -> 3 điểm, bung Polygon -> Segment
    const dedupedCmds = [];
    const seenLhs = new Set();
    for (const c of flattenedCmds) {
        const eqIdx = c.indexOf('=');
        if (eqIdx > 0) {
            const lhs = c.slice(0, eqIdx).trim();
            if (seenLhs.has(lhs)) continue;
            seenLhs.add(lhs);
        }
        dedupedCmds.push(c);
    }

    const segEndpointsMap = new Map();
    const lineAnchorPointsMap = new Map();
    dedupedCmds.forEach((c) => {
        const m = c.match(/^([A-Za-z0-9_']+)\s*=\s*(Segment|Line|Ray)\(\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)\s*\)$/i);
        if (m) {
            const [, v, kind, p1, p2] = m;
            if (kind.toLowerCase() === 'segment') segEndpointsMap.set(v, [p1, p2]);
            if (/^[A-Z]/.test(p1) && /^[A-Z]/.test(p2)) lineAnchorPointsMap.set(v, [p1, p2]);
            else if (/^[A-Z]/.test(p1)) lineAnchorPointsMap.set(v, [p1]);
        }
        const pm = c.match(/^([A-Za-z0-9_']+)\s*=\s*PerpendicularLine\(\s*([A-Za-z0-9_']+)\s*,/i);
        if (pm && /^[A-Z]/.test(pm[2])) lineAnchorPointsMap.set(pm[1], [pm[2]]);
        const bm = c.match(/^([A-Za-z0-9_']+)\s*=\s*AngleBisector\(\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)\s*\)$/i);
        if (bm && /^[A-Z]/.test(bm[3])) lineAnchorPointsMap.set(bm[1], [bm[3]]);
    });

    for (let i = 0; i < dedupedCmds.length; i++) {
        const bis2 = dedupedCmds[i].match(/^([A-Za-z0-9_']+)\s*=\s*AngleBisector\(\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)\s*\)$/i);
        if (bis2) {
            const [, lhs, o1, o2] = bis2;
            const ep1 = segEndpointsMap.get(o1) || (lineAnchorPointsMap.get(o1)?.length === 2 ? lineAnchorPointsMap.get(o1) : null);
            const ep2 = segEndpointsMap.get(o2) || (lineAnchorPointsMap.get(o2)?.length === 2 ? lineAnchorPointsMap.get(o2) : null);
            if (ep1 && ep2) {
                const shared = ep1.find((p) => ep2.includes(p));
                const p1 = ep1.find((p) => p !== shared);
                const p2 = ep2.find((p) => p !== shared);
                if (shared && p1 && p2) {
                    dedupedCmds[i] = `${lhs}=AngleBisector(${p1},${shared},${p2})`;
                    lineAnchorPointsMap.set(lhs, [shared]);
                    healNotes.push(`Sửa AngleBisector(${o1},${o2}) -> AngleBisector(${p1},${shared},${p2})`);
                }
            }
        }
        const polyM = dedupedCmds[i].match(/^([A-Za-z0-9_']+)\s*=\s*Polygon\((.+)\)$/i);
        if (polyM) {
            const pts = splitTopLevelArgs(polyM[2]).filter((p) => /^[A-Z](?:'|_\d+)?$/.test(p));
            if (pts.length >= 3) {
                hiddenSet.add(polyM[1]);
                for (let k = 0; k < pts.length; k++) {
                    const u = pts[k];
                    const v = pts[(k + 1) % pts.length];
                    const sName = `s_poly_${u.toLowerCase()}${v.toLowerCase()}`;
                    if (!seenLhs.has(sName)) {
                        dedupedCmds.push(`${sName}=Segment(${u},${v})`);
                        seenLhs.add(sName);
                        segEndpointsMap.set(sName, [u, v]);
                    }
                }
            }
        }
    }

    // 4. Sắp xếp Topo (DAG Topological Sort)
    const defMap = new Map();
    dedupedCmds.forEach((c) => {
        const eq = c.indexOf('=');
        if (eq > 0) defMap.set(c.slice(0, eq).trim(), c);
    });
    const visited = new Set();
    const sortedCmds = [];
    const visitVar = (v, stack = new Set()) => {
        if (visited.has(v) || stack.has(v)) return;
        stack.add(v);
        const cmd = defMap.get(v);
        if (cmd) {
            const rhs = cmd.slice(cmd.indexOf('=') + 1);
            const tokens = rhs.match(/\b[A-Za-z_][A-Za-z0-9_']*\b/g) || [];
            tokens.forEach((t) => {
                if (defMap.has(t) && t !== v) visitVar(t, stack);
            });
            visited.add(v);
            sortedCmds.push(cmd);
        }
    };
    dedupedCmds.forEach((c) => {
        const eq = c.indexOf('=');
        if (eq > 0) visitVar(c.slice(0, eq).trim());
        else sortedCmds.push(c);
    });

    // 5. Bảo vệ điểm đề bài khỏi danh sách ẩn @hide
    const problemPoints = extractProblemCapitalPoints(problemText);
    problemPoints.forEach((pt) => {
        if (defMap.has(pt)) {
            if (hiddenSet.has(pt)) {
                hiddenSet.delete(pt);
                healNotes.push(`Cứu điểm đề bài ${pt} khỏi danh sách @hide`);
            }
            labeledSet.add(pt);
        }
    });
    defMap.forEach((_, k) => {
        if (/^[A-Z](?:'|_\d+)?$/.test(k) && !k.startsWith('P_') && !hiddenSet.has(k)) {
            labeledSet.add(k);
        }
    });

    // 6. Hậu kiểm đa câu a, b, c, d & Tự động khâu đoạn thẳng thấy được (Auto-Segment Synthesizer)
    const normProb = String(problemText || '').toLowerCase();
    if (defMap.has('A') && defMap.has('B') && defMap.has('C')) {
        const ensureBaseSeg = (u, v) => {
            const hasSeg = sortedCmds.some((c) => {
                const sm = c.match(/^([A-Za-z0-9_']+)\s*=\s*Segment\(\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)\s*\)$/i);
                return sm && !hiddenSet.has(sm[1]) && ((sm[2] === u && sm[3] === v) || (sm[2] === v && sm[3] === u));
            });
            if (!hasSeg) {
                const sVar = `s_base_${u.toLowerCase()}${v.toLowerCase()}`;
                sortedCmds.push(`${sVar}=Segment(${u},${v})`);
                healNotes.push(`Tự động nối cạnh cơ sở ${u}${v}`);
            }
        };
        if (/tam\s+giác\s+abc/i.test(problemText)) {
            ensureBaseSeg('A', 'B');
            ensureBaseSeg('B', 'C');
            ensureBaseSeg('C', 'A');
        }
        if (!defMap.has('H') && /đường\s+cao\s+ah/i.test(problemText)) {
            sortedCmds.push(
                'l_bc_auto=Line(B,C)',
                'l_ah_auto=PerpendicularLine(A,l_bc_auto)',
                'H=Intersect(l_ah_auto,l_bc_auto)',
                's_ah_auto=Segment(A,H)'
            );
            hiddenSet.add('l_bc_auto');
            hiddenSet.add('l_ah_auto');
            labeledSet.add('H');
            defMap.set('H', 'H=Intersect(l_ah_auto,l_bc_auto)');
            healNotes.push('Tự động bổ sung câu b: Đường cao AH vuông góc BC tại H');
        }
        if (!defMap.has('D') && /db\s*=\s*dc/i.test(normProb)) {
            sortedCmds.push(
                'l_ab_auto=Line(A,B)',
                'l_pb_bc_auto=PerpendicularBisector(B,C)',
                'D=Intersect(l_ab_auto,l_pb_bc_auto)',
                's_ad_auto=Segment(A,D)',
                's_cd_auto=Segment(C,D)'
            );
            hiddenSet.add('l_ab_auto');
            hiddenSet.add('l_pb_bc_auto');
            labeledSet.add('D');
            defMap.set('D', 'D=Intersect(l_ab_auto,l_pb_bc_auto)');
            healNotes.push('Tự động bổ sung câu c: Điểm D trên tia đối tia BA thỏa mãn DB = DC');
        }
        if (!defMap.has('K') && defMap.has('D') && /phân\s+giác\s+góc\s+cbd/i.test(normProb) && /cắt\s+cd\s+tại\s+k/i.test(normProb)) {
            sortedCmds.push(
                'l_bis_cbd_auto=AngleBisector(C,B,D)',
                'l_ak_auto=Line(A,l_bis_cbd_auto)',
                'l_cd_auto=Line(C,D)',
                'K=Intersect(l_ak_auto,l_cd_auto)',
                's_ak_auto=Segment(A,K)',
                's_ck_auto=Segment(C,K)'
            );
            hiddenSet.add('l_bis_cbd_auto');
            hiddenSet.add('l_ak_auto');
            hiddenSet.add('l_cd_auto');
            labeledSet.add('K');
            defMap.set('K', 'K=Intersect(l_ak_auto,l_cd_auto)');
            healNotes.push('Tự động bổ sung câu d: Đường thẳng qua A song song phân giác góc CBD cắt CD tại K');
        }
    }

    const existingVisPairs = new Set();
    sortedCmds.forEach((c) => {
        const sm = c.match(/^([A-Za-z0-9_']+)\s*=\s*Segment\(\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)\s*\)$/i);
        if (sm && !hiddenSet.has(sm[1])) {
            existingVisPairs.add(`${sm[2]}_${sm[3]}`);
            existingVisPairs.add(`${sm[3]}_${sm[2]}`);
        }
    });
    const extraSegCmds = [];
    sortedCmds.forEach((c) => {
        const im = c.match(/^([A-Z](?:'|_\d+)?)\s*=\s*Intersect\(\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)/i);
        if (im) {
            const [, pt, o1, o2] = im;
            if (hiddenSet.has(pt) || pt.startsWith('P_')) return;
            [o1, o2].forEach((obj) => {
                const anchors = lineAnchorPointsMap.get(obj) || [];
                if (anchors.length === 1) {
                    const anc = anchors[0];
                    if (anc !== pt && !existingVisPairs.has(`${anc}_${pt}`)) {
                        const sVar = `s_vis_${anc.toLowerCase()}${pt.toLowerCase()}_${autoVarIdx++}`;
                        extraSegCmds.push(`${sVar}=Segment(${anc},${pt})`);
                        existingVisPairs.add(`${anc}_${pt}`);
                        existingVisPairs.add(`${pt}_${anc}`);
                        healNotes.push(`Tự nối đoạn thẳng thấy được ${anc}${pt} (do đường dựng ${obj} bị ẩn)`);
                    }
                } else if (anchors.length === 2) {
                    const [a1, a2] = anchors;
                    if (!existingVisPairs.has(`${a1}_${a2}`) && !existingVisPairs.has(`${a1}_${pt}`) && !existingVisPairs.has(`${a2}_${pt}`)) {
                        const sVar = `s_vis_${a1.toLowerCase()}${pt.toLowerCase()}_${autoVarIdx++}`;
                        extraSegCmds.push(`${sVar}=Segment(${a1},${pt})`);
                        existingVisPairs.add(`${a1}_${pt}`);
                        existingVisPairs.add(`${pt}_${a1}`);
                        healNotes.push(`Tự nối đoạn thẳng thấy được ${a1}${pt} trên đường thẳng ${a1}${a2}`);
                    }
                }
            });
        }
    });
    sortedCmds.push(...extraSegCmds);

    // 7. Biên dịch kho 15 lệnh kí hiệu @symbols
    const compiled_symbol_commands = [];
    const parallel_marks = [];
    const vector_arrows = [];
    const arc_marks = [];
    const length_labels = [];
    const dashed_segments = [];
    const line_labels = [...rawLineLabels];
    const angle_labels = [...rawAngleLabels];
    const perms = extractPermittedDecorationsFromProblem(problemText);

    if (decorationMode !== 'minimal') {
        let symIdx = 1;
        symbolsList.forEach((sym) => {
            const m = sym.match(/^([a-z_]+)\((.*)\)$/i);
            if (!m) return;
            const fn = m[1].toLowerCase();
            const args = splitTopLevelArgs(m[2]);
            if (fn === 'right_angle' && args.length >= 3) {
                if (decorationMode === 'auto' && !perms.allowRightAngles) return;
                compiled_symbol_commands.push(`ang_rt_${symIdx++}=Angle(${args[0]},${args[1]},${args[2]})`);
            } else if (fn === 'perp_lines' && args.length >= 5) {
                if (decorationMode === 'auto' && !perms.allowRightAngles) return;
                const [A, B, C, , H] = args;
                const p1 = A !== H ? A : B;
                const p2 = C !== H ? C : args[3];
                compiled_symbol_commands.push(`ang_perp_${symIdx++}=Angle(${p1},${H},${p2})`);
            } else if (fn === 'tangent_perp' && args.length >= 3) {
                compiled_symbol_commands.push(`ang_tan_${symIdx++}=Angle(${args[0]},${args[1]},${args[2]})`);
            } else if ((fn === 'equal_seg' || fn === 'midpoint_ticks') && args.length >= 4) {
                if (decorationMode === 'auto' && !perms.allowEqualSegments) return;
                const ticks = parseInt(args[4] || '1', 10) || 1;
                const findOrMakeSeg = (p1, p2) => {
                    for (const c of sortedCmds) {
                        const sm = c.match(/^([A-Za-z0-9_']+)\s*=\s*Segment\(\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)\s*\)$/i);
                        if (sm && ((sm[2] === p1 && sm[3] === p2) || (sm[2] === p2 && sm[3] === p1))) return sm[1];
                    }
                    const sName = `s_tick_${p1}_${p2}_${symIdx++}`;
                    sortedCmds.push(`${sName}=Segment(${p1},${p2})`);
                    return sName;
                };
                const s1 = findOrMakeSeg(args[0], args[1]);
                const s2 = findOrMakeSeg(args[2], args[3]);
                compiled_symbol_commands.push(`SetDecoration(${s1},${ticks})`, `SetDecoration(${s2},${ticks})`);
            } else if (fn === 'equal_ang' && args.length >= 6) {
                if (decorationMode === 'auto' && !perms.allowEqualAngles) return;
                const a1 = `ang_eq_${symIdx++}`;
                const a2 = `ang_eq_${symIdx++}`;
                compiled_symbol_commands.push(`${a1}=Angle(${args[0]},${args[1]},${args[2]})`, `${a2}=Angle(${args[3]},${args[4]},${args[5]})`);
            } else if (fn === 'bisector_angles' && args.length >= 4) {
                const a1 = `ang_bis_${symIdx++}`;
                const a2 = `ang_bis_${symIdx++}`;
                compiled_symbol_commands.push(`${a1}=Angle(${args[0]},${args[1]},${args[2]})`, `${a2}=Angle(${args[2]},${args[1]},${args[3]})`);
            } else if (fn === 'angle_arc' && args.length >= 3) {
                compiled_symbol_commands.push(`ang_arc_${symIdx++}=Angle(${args[0]},${args[1]},${args[2]})`);
            } else if (fn === 'angle_label' && args.length >= 4) {
                const aName = `ang_lbl_${symIdx++}`;
                const txt = args[3].replace(/^["']|["']$/g, '');
                compiled_symbol_commands.push(`${aName}=Angle(${args[0]},${args[1]},${args[2]})`);
                angle_labels.push(`${aName}=${txt}`);
            } else if (fn === 'parallel_mark' && args.length >= 4) {
                if (decorationMode === 'auto' && !perms.allowParallelMarks) return;
                const arr = parseInt(args[4] || '1', 10) || 1;
                parallel_marks.push({ p1: args[0], p2: args[1], arrows: arr }, { p1: args[2], p2: args[3], arrows: arr });
            } else if (fn === 'vector_arrow' && args.length >= 2) {
                vector_arrows.push({ p1: args[0], p2: args[1] });
            } else if (fn === 'arc_mark' && args.length >= 3) {
                arc_marks.push({ center: args[0], p1: args[1], p2: args[2], ticks: parseInt(args[3] || '1', 10) || 1 });
            } else if (fn === 'seg_label' && args.length >= 3) {
                length_labels.push({ p1: args[0], p2: args[1], text: args[2].replace(/^["']|["']$/g, '') });
            } else if (fn === 'line_label' && args.length >= 2) {
                line_labels.push(`${args[0]}=${args[1].replace(/^["']|["']$/g, '')}`);
            } else if (fn === 'dashed_seg' && args.length >= 2) {
                const p1 = args[0];
                const p2 = args[1];
                let found = false;
                for (const c of sortedCmds) {
                    const sm = c.match(/^([A-Za-z0-9_']+)\s*=\s*Segment\(\s*([A-Za-z0-9_']+)\s*,\s*([A-Za-z0-9_']+)\s*\)$/i);
                    if (sm && ((sm[2] === p1 && sm[3] === p2) || (sm[2] === p2 && sm[3] === p1))) {
                        dashed_segments.push(sm[1]);
                        found = true;
                    }
                }
                if (!found && p1 && p2) {
                    const sName = `s_dash_${p1.toLowerCase().replace(/[^a-z0-9]/g, '')}_${p2.toLowerCase().replace(/[^a-z0-9]/g, '')}_${symIdx++}`;
                    sortedCmds.push(`${sName}=Segment(${p1},${p2})`);
                    dashed_segments.push(sName);
                    healNotes.push(`Tự động bổ sung đoạn nét đứt ${p1}${p2} cho hình học không gian 3D`);
                }
            }
        });
    }

    return {
        reasoning,
        commands: sortedCmds,
        symbols: symbolsList,
        compiled_symbol_commands,
        parallel_marks,
        vector_arrows,
        arc_marks,
        length_labels,
        dashed_segments,
        hidden_objects: Array.from(hiddenSet),
        labeled_points: Array.from(labeledSet),
        line_labels,
        angle_labels,
        healNotes,
        rawThought: raw.rawThought || '',
        sourceLabel: raw.sourceLabel || 'GeoAI Compiler v25.5'
    };
}

/**
 * FALLBACK NỘI BỘ DETERMINISTIC (compileVietnameseGeometryLocally):
 * Tự động phân tích đề bài tiếng Việt và dựng Blueprint chuẩn SGK khi API upstream gặp sự cố.
 */
export function compileVietnameseGeometryLocally(problemText = '', decorationMode = 'auto') {
    const t = String(problemText || '').trim();
    const low = t.toLowerCase();
    const pts = extractProblemCapitalPoints(t);
    const l = pts.length > 0 ? pts : ['A', 'B', 'C'];
    const c = [];
    const s = [];
    const h = [];

    const isRightAtA = /vuông\s+tại\s+a\b/i.test(t);
    const isRightAtB = /vuông\s+tại\s+b\b/i.test(t);
    const isRightAtC = /vuông\s+tại\s+c\b/i.test(t);
    const hasCircleO = /đường\s+tròn\s*\(\s*o/i.test(t) || /nội\s+tiếp\s+đường\s+tròn/i.test(t);
    const hasTangentsFromM = /từ\s+điểm\s+m\s+nằm\s+ngoài/i.test(t) || /tiếp\s+tuyến\s+ma\s*,\s*mb/i.test(t);
    const hasTangentsFromA = /từ\s+(?:điểm\s+)?a\s+nằm\s+ngoài/i.test(t) || /tiếp\s+tuyến\s+ab\s*,\s*ac/i.test(t);

    const isPyramidSABCD = /chóp\s+s\.abcd/i.test(low);
    const isPyramidSABC = /chóp\s+s\.abc|tứ\s*diện/i.test(low);
    const isPrism = /lăng\s*trụ/i.test(low);
    const isBoxOrCube = /hình\s*hộp|lập\s*phương/i.test(low);

    if (isPyramidSABCD) {
        c.push(
            'A=(-1.5,0.5)',
            'B=(-3.5,-1.8)',
            'C=(1.5,-1.8)',
            'D=(3.5,0.5)',
            'S=(-1.5,4.5)',
            's_ab=Segment(A,B)',
            's_bc=Segment(B,C)',
            's_cd=Segment(C,D)',
            's_da=Segment(D,A)',
            's_sa=Segment(S,A)',
            's_sb=Segment(S,B)',
            's_sc=Segment(S,C)',
            's_sd=Segment(S,D)'
        );
        s.push('dashed_seg(A,B)', 'dashed_seg(D,A)', 'dashed_seg(S,A)');
    } else if (isPyramidSABC) {
        c.push(
            'A=(-0.8,0.3)',
            'B=(-3.5,-1.8)',
            'C=(3.5,-1.8)',
            'S=(-0.8,4.5)',
            's_ab=Segment(A,B)',
            's_bc=Segment(B,C)',
            's_ac=Segment(A,C)',
            's_sa=Segment(S,A)',
            's_sb=Segment(S,B)',
            's_sc=Segment(S,C)'
        );
        s.push('dashed_seg(A,B)', 'dashed_seg(A,C)', 'dashed_seg(S,A)');
    } else if (isPrism) {
        c.push(
            'A=(-1,-0.5)',
            'B=(-3,-2)',
            'C=(2.5,-2)',
            "A'=(-1,3.5)",
            "B'=(-3,2)",
            "C'=(2.5,2)",
            's_ab=Segment(A,B)',
            's_bc=Segment(B,C)',
            's_ac=Segment(A,C)',
            "s_a1b1=Segment(A',B')",
            "s_b1c1=Segment(B',C')",
            "s_a1c1=Segment(A',C')",
            "s_aa1=Segment(A,A')",
            "s_bb1=Segment(B,B')",
            "s_cc1=Segment(C,C')"
        );
        s.push('dashed_seg(A,C)', "dashed_seg(A,A')");
    } else if (isBoxOrCube) {
        c.push(
            'A=(-1.5,-0.5)',
            'B=(-3.5,-2.5)',
            'C=(1.5,-2.5)',
            'D=(3.5,-0.5)',
            "A'=(-1.5,3.5)",
            "B'=(-3.5,1.5)",
            "C'=(1.5,1.5)",
            "D'=(3.5,3.5)",
            's_ab=Segment(A,B)',
            's_bc=Segment(B,C)',
            's_cd=Segment(C,D)',
            's_da=Segment(D,A)',
            "s_a1b1=Segment(A',B')",
            "s_b1c1=Segment(B',C')",
            "s_c1d1=Segment(C',D')",
            "s_d1a1=Segment(D',A')",
            "s_aa1=Segment(A,A')",
            "s_bb1=Segment(B,B')",
            "s_cc1=Segment(C,C')",
            "s_dd1=Segment(D,D')"
        );
        s.push('dashed_seg(A,B)', 'dashed_seg(D,A)', "dashed_seg(A,A')");
    } else if (hasCircleO && (hasTangentsFromM || hasTangentsFromA)) {
        const extPt = hasTangentsFromM ? 'M' : 'A';
        const t1 = hasTangentsFromM ? 'A' : 'B';
        const t2 = hasTangentsFromM ? 'B' : 'C';
        c.push(
            'O=(0,0)',
            'P_r=(3,0)',
            'c_o=Circle(O,P_r)',
            `${extPt}=(-6.2,0)`,
            `l_t1=Tangent(${extPt},c_o,1)`,
            `l_t2=Tangent(${extPt},c_o,2)`,
            `${t1}=Intersect(l_t1,c_o)`,
            `${t2}=Intersect(l_t2,c_o)`,
            `s_m1=Segment(${extPt},${t1})`,
            `s_m2=Segment(${extPt},${t2})`,
            `s_o1=Segment(O,${t1})`,
            `s_o2=Segment(O,${t2})`,
            `s_om=Segment(O,${extPt})`,
            `s_12=Segment(${t1},${t2})`
        );
        h.push('P_r', 'l_t1', 'l_t2');
        s.push(`right_angle(${extPt},${t1},O)`, `right_angle(${extPt},${t2},O)`);
        if (l.includes('H')) {
            c.push(`l_om=Line(O,${extPt})`, `l_12=Line(${t1},${t2})`, 'H=Intersect(l_om,l_12)');
            h.push('l_om', 'l_12');
            s.push(`right_angle(${extPt},H,${t1})`);
        }
    } else if (isRightAtA || isRightAtB || isRightAtC) {
        const vRight = isRightAtB ? 'B' : isRightAtC ? 'C' : 'A';
        const vTop = vRight === 'B' ? 'A' : 'B';
        const vRightX = vRight === 'C' ? 'A' : 'C';
        c.push(
            `${vRight}=(0,0)`,
            `${vTop}=(0,3)`,
            `${vRightX}=(4.5,0)`,
            `s_1=Segment(${vRight},${vTop})`,
            `s_2=Segment(${vTop},${vRightX})`,
            `s_3=Segment(${vRight},${vRightX})`
        );
        s.push(`right_angle(${vTop},${vRight},${vRightX})`);
        if (l.includes('H') || /đường\s+cao/i.test(low)) {
            c.push(
                `l_hyp=Line(${vTop},${vRightX})`,
                `l_alt=PerpendicularLine(${vRight},l_hyp)`,
                'H=Intersect(l_alt,l_hyp)',
                `s_ah=Segment(${vRight},H)`
            );
            h.push('l_hyp', 'l_alt');
            s.push(`right_angle(${vRight},H,${vTop})`);
        }
        if (l.includes('M') && /trung\s+điểm/i.test(low)) {
            c.push(`M=Midpoint(${vTop},${vRightX})`, `s_am=Segment(${vRight},M)`);
        }
    } else {
        // Mặc định: Tam giác nhọn ABC (kèm đường tròn ngoại tiếp O và 3 đường cao nếu có trong đề)
        c.push(
            'A=(0.5,4)',
            'B=(-3,-1.5)',
            'C=(3.5,-1.5)',
            's_ab=Segment(A,B)',
            's_bc=Segment(B,C)',
            's_ca=Segment(C,A)'
        );
        if (hasCircleO || l.includes('O')) {
            c.push('O=TriangleCenter(A,B,C,3)', 'c_o=Circle(O,A)');
        }
        if (l.includes('D') && /đường\s+cao\s+ad/i.test(low)) {
            c.push('l_bc=Line(B,C)', 'l_ad=PerpendicularLine(A,l_bc)', 'D=Intersect(l_ad,l_bc)', 's_ad=Segment(A,D)');
            h.push('l_bc', 'l_ad');
            s.push('right_angle(A,D,C)');
        }
        if (l.includes('E') && /đường\s+cao.*be/i.test(low)) {
            c.push('l_ac=Line(A,C)', 'l_be=PerpendicularLine(B,l_ac)', 'E=Intersect(l_be,l_ac)', 's_be=Segment(B,E)');
            h.push('l_ac', 'l_be');
            s.push('right_angle(B,E,C)');
        }
        if (l.includes('F') && /đường\s+cao.*cf/i.test(low)) {
            c.push('l_ab=Line(A,B)', 'l_cf=PerpendicularLine(C,l_ab)', 'F=Intersect(l_cf,l_ab)', 's_cf=Segment(C,F)');
            h.push('l_ab', 'l_cf');
            s.push('right_angle(C,F,B)');
        }
        if (l.includes('H')) {
            if (c.some(cmd => cmd.startsWith('D=')) && c.some(cmd => cmd.startsWith('E='))) {
                c.push('H=Intersect(l_ad,l_be)');
            } else {
                c.push('l_bc_h=Line(B,C)', 'l_ah=PerpendicularLine(A,l_bc_h)', 'H=Intersect(l_ah,l_bc_h)', 's_ah=Segment(A,H)');
                h.push('l_bc_h', 'l_ah');
                s.push('right_angle(A,H,C)');
            }
        }
        if (l.includes('M') && /trung\s+điểm.*bc/i.test(low)) {
            c.push('M=Midpoint(B,C)', 's_am=Segment(A,M)');
        }
    }

    const raw = {
        r: 'Đã dựng hình bằng bộ biên dịch dự phòng chuẩn SGK (Local Deterministic Compiler v25.5).',
        l,
        c,
        s,
        h,
        sourceLabel: 'GeoAI Local Deterministic Healer v25.5'
    };
    const healed = sanitizeAndHealBlueprint(raw, problemText, decorationMode);
    if (healed) {
        healed.healNotes.push('Kích hoạt chế độ tự chữa lành nội bộ (compileVietnameseGeometryLocally)');
    }
    return healed;
}
