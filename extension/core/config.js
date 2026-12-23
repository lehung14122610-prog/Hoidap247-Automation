/**
 * CORE CONFIGURATION & CONSTANTS — Hoidap247 Automation
 * Quản lý cấu hình Cloud Firestore, Model AI, Map Lớp/Môn, Zero-Trust Backend URLs và TinyMCE Code Formatter.
 */

// === CẤU HÌNH FIREBASE & WORKER BACKEND (ZERO-TRUST) ===
export const EXT_FIREBASE_API_KEY = "AIzaSyCmS4n-NLhuxJK9Sov_WUjaH_tnNHVsqkA";
export const EXT_ADMIN_EMAIL = "lehung14122610@gmail.com";
export const FREE_DAILY_LIMIT = 10;

export let BACKEND_SERVER_URL = "https://hoidap-backend.lehung14122610.workers.dev";
export let apiKey = "server_backend_active";
export let serverApiKey = "server_backend_active";

export function setBackendServerUrl(url) {
    if (url) BACKEND_SERVER_URL = url;
}

export function setApiKey(key) {
    apiKey = key;
}

export function setServerApiKey(key) {
    serverApiKey = key;
}

// === GRADE-SUBJECT MAPPING ===
export const GRADE_SUBJECT_MAP = {
    // Cấp 1: Lớp 1-5
    '1': ['Toán Học', 'Tiếng Anh', 'Tiếng Việt', 'Lịch Sử', 'Địa Lý', 'Đạo đức', 'Tin Học', 'Môn khác'],
    '2': ['Toán Học', 'Tiếng Anh', 'Tiếng Việt', 'Lịch Sử', 'Địa Lý', 'Đạo đức', 'Tin Học', 'Môn khác'],
    '3': ['Toán Học', 'Tiếng Anh', 'Tiếng Việt', 'Lịch Sử', 'Địa Lý', 'Đạo đức', 'Tin Học', 'Môn khác'],
    '4': ['Toán Học', 'Tiếng Anh', 'Tiếng Việt', 'Lịch Sử', 'Địa Lý', 'Đạo đức', 'Tin Học', 'Môn khác'],
    '5': ['Toán Học', 'Tiếng Anh', 'Tiếng Việt', 'Lịch Sử', 'Địa Lý', 'Đạo đức', 'Tin Học', 'Môn khác'],
    // Cấp 2: Lớp 6-9
    '6': ['Toán Học', 'Tiếng Anh', 'Ngữ Văn', 'KHTN', 'Lịch Sử & Địa Lý', 'GDCD', 'Tin Học', 'Công Nghệ'],
    '7': ['Toán Học', 'Tiếng Anh', 'Ngữ Văn', 'KHTN', 'Lịch Sử & Địa Lý', 'GDCD', 'Tin Học', 'Công Nghệ'],
    '8': ['Toán Học', 'Tiếng Anh', 'Ngữ Văn', 'KHTN', 'Lịch Sử & Địa Lý', 'GDCD', 'Tin Học', 'Công Nghệ'],
    '9': ['Toán Học', 'Tiếng Anh', 'Ngữ Văn', 'KHTN', 'Lịch Sử & Địa Lý', 'GDCD', 'Tin Học', 'Công Nghệ'],
    // Cấp 3: Lớp 10-12
    '10': ['Toán Học', 'Vật Lý', 'Hóa Học', 'Tiếng Anh', 'Ngữ Văn', 'Sinh Học', 'Lịch Sử', 'Địa Lý', 'GDCD', 'Tin Học', 'Công Nghệ', 'Môn khác'],
    '11': ['Toán Học', 'Vật Lý', 'Hóa Học', 'Tiếng Anh', 'Ngữ Văn', 'Sinh Học', 'Lịch Sử', 'Địa Lý', 'GDCD', 'Tin Học', 'Công Nghệ', 'Môn khác'],
    '12': ['Toán Học', 'Vật Lý', 'Hóa Học', 'Tiếng Anh', 'Ngữ Văn', 'Sinh Học', 'Lịch Sử', 'Địa Lý', 'GDCD', 'Tin Học', 'Công Nghệ', 'Môn khác']
};

// === 15 SUBJECT URLS MAPPING ON HOIDAP247 ===
export const SUBJECT_URL_MAP = {
    'Toán Học': 'https://hoidap247.com/mon-toan',
    'Vật Lý': 'https://hoidap247.com/mon-ly',
    'Hóa Học': 'https://hoidap247.com/mon-hoa',
    'Tiếng Anh': 'https://hoidap247.com/mon-tieng-anh',
    'Ngữ Văn': 'https://hoidap247.com/mon-van',
    'Sinh Học': 'https://hoidap247.com/mon-sinh',
    'Lịch Sử': 'https://hoidap247.com/mon-su',
    'Địa Lý': 'https://hoidap247.com/mon-dia',
    'GDCD': 'https://hoidap247.com/mon-gdcd',
    'Tin Học': 'https://hoidap247.com/mon-tin',
    'Công Nghệ': 'https://hoidap247.com/mon-cong-nghe',
    'Nhạc Họa': 'https://hoidap247.com/mon-nhac-hoa',
    'KHTN': 'https://hoidap247.com/mon-khtn',
    'Lịch Sử & Địa Lý': 'https://hoidap247.com/mon-su-dia',
    'Môn khác': 'https://hoidap247.com/mon-khac'
};

export const SUBJECT_NORMALIZE_MAP = {
    'toán học': 'Toán Học', 'toán': 'Toán Học',
    'vật lý': 'Vật Lý', 'vật lí': 'Vật Lý',
    'hóa học': 'Hóa Học', 'hóa': 'Hóa Học',
    'sinh học': 'Sinh Học', 'sinh': 'Sinh Học',
    'ngữ văn': 'Ngữ Văn', 'văn': 'Ngữ Văn',
    'tiếng anh': 'Tiếng Anh', 'anh': 'Tiếng Anh',
    'tiếng việt': 'Tiếng Việt',
    'lịch sử': 'Lịch Sử', 'sử': 'Lịch Sử',
    'địa lý': 'Địa Lý', 'địa lí': 'Địa Lý', 'địa': 'Địa Lý',
    'lịch sử địa lý': 'Lịch Sử & Địa Lý', 'lịch sử và địa lý': 'Lịch Sử & Địa Lý',
    'lịch sử & địa lý': 'Lịch Sử & Địa Lý', 'ls&đl': 'Lịch Sử & Địa Lý',
    'khoa học tự nhiên': 'KHTN', 'khtn': 'KHTN',
    'giáo dục công dân': 'GDCD', 'gdcd': 'GDCD',
    'công nghệ': 'Công Nghệ',
    'tin học': 'Tin Học', 'tin': 'Tin Học',
    'đạo đức': 'Đạo đức',
    'nhạc họa': 'Nhạc Họa', 'âm nhạc': 'Âm nhạc', 'nhạc': 'Âm nhạc',
    'mỹ thuật': 'Mỹ thuật', 'mĩ thuật': 'Mỹ thuật', 'họa': 'Mỹ thuật',
    'khác': 'Môn khác', 'môn khác': 'Môn khác'
};

export function normalizeSubjectName(rawSubject) {
    if (!rawSubject) return 'Môn khác';
    const key = rawSubject.toLowerCase().trim();
    return SUBJECT_NORMALIZE_MAP[key] || rawSubject;
}

// === CLOUD CONFIG OBJECT ===
export let cloudConfig = {
    selectors: {
        qBox: '.content-ques, .h-question, .question-box, #content-question, .content-page-answer',
        qText: '.content-ques p, .content-ques, h2.style-question, .question-content, [itemprop="text"], .detail-question, .content-q, .text-question, .q-detail, .question-detail, .box-q .content, .question-box .content, h1.title-q, .q-content',
        imgBox: '#hd247-question-detail .box-answer, .box-answer, .h-question, .box-q',
        imgList: '.img-current img, .img-userq img, .question-content img, .detail-question img, .content-q img, .text-question img, img',
        infoNode: '.info-question1, .info-q'
    },
    prompts: {
        withImage: `Hãy giải bài tập TRONG HÌNH ẢNH đính kèm theo kiến thức lớp {{GRADE}}, môn {{SUBJECT}}. 
TUÂN THỦ NGHIÊM NGẶT CÁC QUY TẮC SAU:
1. ƯU TIÊN ĐỌC ĐỀ TRONG ẢNH. Bỏ qua phần chữ trích xuất nếu nó bị lỗi font/dính rác.
2. Trả lời luôn, TUYỆT ĐỐI KHÔNG CÓ bất kỳ câu dẫn nhập hay kết luận dư thừa. Đi thẳng vào lời giải.
3. Trả lời vừa tầm học sinh lớp {{GRADE}}, ngắn gọn, súc tích.
4. Tuyệt đối KHÔNG SỬ DỤNG ký tự "*" (dấu sao) trong văn bản. Dùng dấu gạch ngang "-" thay cho bullet points.
5. Bắt buộc ưu tiên dùng LaTeX cho các công thức, biểu thức.
6. ĐỐI VỚI BÀI TẬP LẬP TRÌNH: BẮT BUỘC đặt toàn bộ mã nguồn vào trong khối code markdown chuẩn kèm tên ngôn ngữ tương ứng (ví dụ: \`\`\`cpp, \`\`\`python, \`\`\`pascal). Không bọc code trong LaTeX.
7. QUY TẮC VẼ HÌNH HÌNH HỌC PHẲNG (MÔN TOÁN): Nếu câu hỏi thuộc môn Toán và là bài toán Hình học phẳng có yêu cầu vẽ hình, cần hình minh họa để giải, sau khi viết xong toàn bộ lời giải chi tiết, BẮT BUỘC xuống dòng ở vị trí cuối cùng của bài làm và in ra chính xác chuỗi ký tự đánh dấu:
T-P-R-A-D-T-B-D
TUYỆT ĐỐI KHÔNG giải thích ý nghĩa chuỗi này, không thêm dấu chấm hay bất kỳ ký tự nào sau chuỗi T-P-R-A-D-T-B-D.`,
        noImage: `Hãy trả lời câu hỏi sau theo kiến thức lớp {{GRADE}}, môn {{SUBJECT}} và tuân thủ NGHIÊM NGẶT các quy tắc sau: 
1. Trả lời luôn, TUYỆT ĐỐI KHÔNG CÓ bất kỳ câu dẫn nhập hay kết luận dư thừa. Đi thẳng vào lời giải.
2. Trả lời vừa tầm học sinh lớp {{GRADE}}, ngắn gọn, súc tích.
3. Tuyệt đối KHÔNG SỬ DỤNG ký tự "*" (dấu sao) trong văn bản. Dùng dấu gạch ngang "-" thay cho bullet points.
4. Bắt buộc ưu tiên dùng LaTeX cho các công thức, biểu thức.
5. ĐỐI VỚI BÀI TẬP LẬP TRÌNH: BẮT BUỘC đặt toàn bộ mã nguồn vào trong khối code markdown chuẩn kèm tên ngôn ngữ tương ứng (ví dụ: \`\`\`cpp, \`\`\`python, \`\`\`pascal). Không bọc code trong LaTeX.
6. QUY TẮC VẼ HÌNH HÌNH HỌC PHẲNG (MÔN TOÁN): Nếu câu hỏi thuộc môn Toán và là bài toán Hình học phẳng có yêu cầu vẽ hình, cần hình minh họa để giải, sau khi viết xong toàn bộ lời giải chi tiết, BẮT BUỘC xuống dòng ở vị trí cuối cùng của bài làm và in ra chính xác chuỗi ký tự đánh dấu:
T-P-R-A-D-T-B-D
TUYỆT ĐỐI KHÔNG giải thích ý nghĩa chuỗi này, không thêm dấu chấm hay bất kỳ ký tự nào sau chuỗi T-P-R-A-D-T-B-D.`
    },
    betaGeometryDraw: {
        enabled: true,
        stripTriggerToken: true,
        insertPosition: 'top',
        allowedGroup: 'all',
        label: 'AI Vẽ Hình (Beta)',
        renderConfig: {
            decorationMode: 'auto',
            framingMode: 'labeled',
            cropMode: 'smart_tight',
            expScale: 2,
            sgkFontMode: 'medium',
            arcSizePx: 14,
            paddingPercent: 12,
            sgkVectorSerif: true,
            showAuxLines: false,
            expTransparent: false
        }
    },
    betaAutoRouter: {
        enabled: true,
        allowedScope: 'all',
        mode: 'opt_in_auto'
    },
    injectionCode: 'if (typeof tinymce !== "undefined") { let editor = tinymce.get("answer_content") || tinymce.activeEditor; if (editor) { editor.setContent(`{{FORMATTED_ANSWER}}`); editor.fire("change"); document.body.setAttribute("data-filled", "true"); } }',
    answerBlacklist: '.box-reply, .item-answer, .answer-item, .box-answer-content, .list-answer, [itemprop="suggestedAnswer"], [itemprop="acceptedAnswer"], .reply-content, .answer-content, .box-answering, .content-answer-1, .enable-event-click, .comment-ques, .bg-comment, .cmt_question, div[id^="cmt_question"], div[id^="answer_"]',
    fullDetectTexts: 'đã có đủ người trả lời,không thể trả lời,câu hỏi đã được trả lời đầy đủ,đã có 2 câu trả lời,hết lượt trả lời,bạn không thể trả lời câu hỏi của mình,không thể trả lời câu hỏi do mình tạo ra',
    fullDetectSelectors: '.btn-send-answer[disabled], .lock-answer, .btn-full-answer, .btn-disabled, .bg-answer, .edit-question',
    skipSubjects: 'nhạc,họa,nhạc họa,âm nhạc,mỹ thuật,mĩ thuật,khác',
    subjectDict: '{"toán học":"Toán Học","toán":"Toán Học","vật lý":"Vật Lý","vật lí":"Vật Lý","hóa học":"Hóa Học","hóa":"Hóa Học","sinh học":"Sinh Học","sinh":"Sinh Học","ngữ văn":"Ngữ Văn","văn":"Ngữ Văn","tiếng anh":"Tiếng Anh","anh":"Tiếng Anh","lịch sử địa lý":"Lịch Sử & Địa Lý","lịch sử và địa lý":"Lịch Sử & Địa Lý","lịch sử & địa lý":"Lịch Sử & Địa Lý","lịch sử":"Lịch Sử","sử":"Lịch Sử","địa lý":"Địa Lý","địa lí":"Địa Lý","địa":"Địa Lý","tin học":"Tin Học","tin":"Tin Học","giáo dục công dân":"GDCD","gdcd":"GDCD","công nghệ":"Công Nghệ","khoa học tự nhiên":"KHTN","khtn":"KHTN","đạo đức":"Đạo đức","tiếng việt":"Tiếng Việt","nhạc họa":"Nhạc Họa","âm nhạc":"Âm nhạc","nhạc":"Âm nhạc","mỹ thuật":"Mỹ thuật","mĩ thuật":"Mỹ thuật","họa":"Mỹ thuật","khác":"Môn khác","môn khác":"Môn khác"}',
    uselessTextPatterns: [
        'giúp mình', 'giúp em', 'giúp tớ', 'giúp mk', 'giúp mik', 'giúp với', 'giup voi', 'giúp mình với', 'giúp em với', 'giúp tớ với', 'giúp mk với', 'giúp mik với',
        'help', 'help me', 'helppp', 'helpp', 'hlep', 'pls help', 'help pls',
        'giải giúp', 'giải hộ', 'giải dùm', 'giải giùm', 'giải bài này', 'giải giúp em', 'giải giúp mình', 'giải hộ em', 'giải hộ mình', 'giải dùm em', 'giải dùm mình', 'giải bài', 'giải bài này giúp', 'giải giúp với', 'giải hộ với',
        'ai giúp', 'ai giải', 'ai biết', 'ai giúp mình', 'ai giúp em', 'ai giải giúp', 'ai biết giải', 'ai giải được',
        'mn giúp', 'mn giải', 'mọi người giúp', 'mọi người giải', 'mn ơi', 'mn ơi giúp', 'mọi người ơi', 'các bạn giúp', 'các bạn ơi', 'bạn nào giúp', 'bạn nào biết',
        'làm giúp', 'làm hộ', 'làm dùm', 'làm giúp em', 'làm giúp mình', 'làm hộ em', 'làm hộ mình', 'làm dùm em',
        'cần gấp', 'gấp lắm', 'gấp ạ', 'gấp', 'giúp gấp', 'cần giúp gấp', 'khẩn cấp',
        'giúp đi', 'giải đi', 'làm đi', 'trả lời đi', 'giúp em đi', 'giải giúp đi', 'nhanh giúp', 'giúp nhanh',
        'cứu', 'cứu em', 'cứu mình', 'cứu tớ', 'cứu với', 'sos', 'cầu cứu',
        'xin giúp', 'xin giải', 'xin hỏi', 'hỏi bài', 'cho em hỏi', 'cho hỏi', 'cho mình hỏi', 'hỏi',
        'câu này', 'bài này', 'đề này', 'bài tập', 'bài tập này', 'câu hỏi', 'đề bài',
        'giúp ik', 'giúp ik ạ', 'thanks', 'cảm ơn', 'cảm ơn trước', 'tks', 'thank', 'plss', 'pls', 'please', 'plz',
        'ai đó giúp', 'ai đó', 'giúp mình bài này', 'bài này giúp mình', 'giải bài này hộ',
        'mình cần giúp', 'em cần giúp', 'tớ cần giúp', 'mk cần giúp',
        'giúp mình giải', 'giúp em giải', 'giúp tớ giải', 'giúp mk giải', 'giúp mik giải',
        'ai giúp được không', 'giúp được không', 'giải được không', 'làm được không',
        'giúp mình nhé', 'giúp em nhé', 'giúp tớ nhé', 'giúp nha', 'giải nha',
        'giúp m', 'giúp e', 'giup m', 'giup e', 'giup', 'giai', 'lam giup', 'giai giup',
        'bài khó quá', 'khó quá', 'không biết làm', 'ko biết làm', 'k biết làm', 'hem biết', 'hổng biết', 'chịu', 'bó tay',
        'đăng lại', 'nộp gấp', 'sắp hết hạn', 'mai nộp', 'deadline', 'gấp gấp', 'giải gấp', 'cần gấp lắm',
        'ai giúp em với', 'ai giúp mình với',
        'mình không biết làm', 'em không biết làm', 'ko hiểu', 'k hiểu', 'không hiểu bài', 'em không hiểu', 'mình không hiểu',
        'khó quá ai giúp', 'bài này khó quá', 'em chịu', 'mình chịu',
        'giải hết giúp', 'giải tất cả giúp', 'làm hết giúp', 'giải từng câu giúp',
        'mọi người giúp em với', 'mọi người giải giúp em', 'mn giúp em với', 'mn giải giúp em',
        'các bạn giúp mình với', 'các bạn giải giúp', 'mong mn giúp', 'mong mọi người giúp',
        'nhờ mn giúp', 'nhờ mọi người giúp', 'nhờ giải giúp', 'nhờ giải hộ', 'nhờ làm giúp',
        'xin mn giúp', 'xin mọi người giúp', 'giúp em bài này', 'giúp mình bài này với',
        'giải giúp em bài này', 'giải hộ em bài này', 'bạn ơi giúp', 'bạn ơi giải giúp',
        'anh chị giúp', 'anh chị giải giúp', 'anh ơi giúp', 'chị ơi giúp', 'thầy cô giúp',
        'giúp em với ạ', 'giúp mình với ạ', 'giúp với ạ', 'giải giúp với ạ', 'giải hộ với ạ',
        'cám ơn nhiều', 'cảm ơn nhiều', 'thanks nhiều', 'xin cảm ơn', 'cảm ơn ạ', 'thanks ạ', 'tks ạ',
        'dạ em cần giúp', 'dạ giúp em', 'dạ giải giúp em', 'em xin giúp', 'mình xin giúp',
        'giải bài trong hình', 'bài trong hình', 'xem hình', 'như trong hình', 'hình bên dưới',
        'đề trong hình', 'đề trong ảnh', 'bài trong ảnh', 'xem ảnh', 'ảnh bên dưới',
        'như hình', 'giải theo hình', 'đề ở hình', 'đề ở ảnh', 'hình này', 'ảnh này',
        'giúp e vs', 'giup e vs', 'giúp m vs', 'giup m vs', 'giúp vs', 'giup vs', 'giải vs', 'giai vs', 'làm vs', 'lam vs',
        'giúp đc ko', 'giúp đc không', 'giải đc ko', 'giải đc không',
        'giúp đi mà', 'giải đi mà', 'giúp cái', 'giải cái', 'làm cái', 'trả lời cái', 'giúp 1 cái', 'giải 1 cái',
        'giúp tui', 'giải giúp tui', 'giúp tui với', 'tui cần giúp', 'giúp t', 'giải giúp t', 'giúp t với', 'giup t voi',
        'cần người giúp', 'ai rảnh giúp', 'ai rảnh giải', 'có ai giúp không', 'có ai giải không',
        'có bạn nào giúp', 'có ai biết không', 'ai đó giải giúp',
        'xin hãy giúp', 'hãy giúp em', 'hãy giải giúp', 'mong được giúp',
        'đang cần gấp', 'cần câu trả lời', 'ai trả lời giúp', 'trả lời giúp em', 'trả lời giúp mình',
        'giải đáp giúp', 'giải đáp hộ', 'giúp đỡ', 'cần giúp đỡ', 'em cần giúp đỡ',
        'giúp em ạ', 'giải giúp em ạ', 'giúp mình ạ', 'giải giúp mình ạ', 'giúp tớ ạ',
        'nhờ giúp', 'nhờ giải', 'nhờ làm', 'nhờ trả lời', 'ai pro giúp', 'có cao nhân nào', 'cao nhân giúp',
        'giúp em câu này', 'giúp mình câu này', 'giải câu này giúp', 'giải câu này hộ',
        'em đang cần', 'mình đang cần', 'tớ đang cần', 'mik đang cần',
        'giải hộ em với', 'giải dùm em với', 'giải giúp em với', 'làm giúp em với', 'làm hộ em với',
        'giải hộ mình với', 'giải dùm mình với', 'giải giúp mình với', 'làm giúp mình với',
        'em cảm ơn', 'mình cảm ơn', 'cảm ơn mn', 'cảm ơn mọi người', 'cảm ơn các bạn',
        'mình đăng lại', 'đăng lại bài', 'ai giúp em câu này', 'ai giúp mình câu này',
        'giúp em giải bài', 'giúp mình giải bài', 'giúp em làm bài', 'giúp mình làm bài',
        'em bí quá', 'mình bí quá', 'em kẹt quá', 'em khó quá', 'mình khó quá',
        'ai giỏi giúp', 'bạn giỏi giúp', 'ai giỏi giải', 'giỏi toán giúp', 'giỏi lý giúp',
        'mai thi rồi', 'sắp thi', 'mai kiểm tra', 'sắp kiểm tra', 'ngày mai nộp', 'chiều nay nộp',
        'giúp em gấp', 'giúp mình gấp', 'giải gấp giúp', 'cần gấp giúp',
        'huhu giúp', 'huhu', 'hic giúp', 'hic', 'ông bà ơi giúp',
        'bài dưới', 'ở dưới', 'phía dưới', 'bên dưới', 'hình dưới', 'ảnh dưới',
        'em gửi hình', 'mình gửi hình', 'em gửi ảnh', 'mình gửi ảnh', 'em đăng hình', 'mình đăng hình',
        'giải hộ cái', 'giải giúp cái', 'làm giúp cái', 'làm hộ cái',
        'giúp em cái này', 'giúp mình cái này', 'giải cái này giúp', 'làm cái này giúp'
    ].join(',')
};

// === AI MODELS & PROVIDERS CONFIG (GOOGLE GEMINI ONLY) ===
export let aiModelsConfig = {
    'gemini-3.1-flash-lite': { provider: 'gemini', label: '⚡ Gemini 3.1 Flash Lite', enabled: true, freeAccess: true },
    'gemini-3.5-flash-lite': { provider: 'gemini', label: '⚡ Gemini 3.5 Flash Lite', enabled: true, freeAccess: true },
    'gemini-3.6-flash': { provider: 'gemini', label: '🚀 Gemini 3.6 Flash', enabled: true, freeAccess: false },
    'gemini-3.8-flash': { provider: 'gemini', label: '🚀 Gemini 3.8 Flash', enabled: true, freeAccess: false },
    'gemini-4-hydrogen': { provider: 'gemini', label: '⚛️ Gemini 4 Hydrogen', enabled: true, freeAccess: false },
    'gemini-helium': { provider: 'gemini', label: '🎈 Gemini Helium', enabled: true, freeAccess: false }
};

export let louisagaMode = false;

// === DYNAMIC PLAN QUOTAS (SYNCED FROM FIRESTORE config/main) ===
export let planQuotas = {
    freeDailyLimit: 10,
    freeDailyUsage: 100,
    freeAdvancedLimit: 0,
    freeReasoningLimit: 0,
    freeMaxLoops: 10,
    proDailyLimit: 0,
    proDailyUsage: 0,
    proAdvancedLimit: 0,
    proReasoningLimit: 5,
    proMaxLoops: 100,
    usageCostStandard: 10,
    usageCostAdvanced: 15,
    usageCostReasoning: 25,
    geometryUsageMultiplier: 2,
    creditCostVoteTim: 1,
    creditCostVote: 1,
    creditCostThank: 1
};

// === TERMS & PRIVACY POLICY CONFIG ===
export let termsConfig = {
    version: '1.0',
    title: 'Điều Khoản Sử Dụng & Chính Sách Bảo Mật',
    content: ''
};

// Tải cache ban đầu từ local storage nếu có
if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get(['extPlanQuotas', 'extTermsConfig'], (res) => {
        if (res.extPlanQuotas) planQuotas = { ...planQuotas, ...res.extPlanQuotas };
        if (res.extTermsConfig) termsConfig = { ...termsConfig, ...res.extTermsConfig };
    });
}

export const LOUISAGA_DEFAULT_MODEL = 'gemini-3.5-flash-lite';
export const LOUISAGA_ADVANCED_MODEL = 'gemini-3.6-flash';
export const LOUISAGA_REASONING_MODEL = 'gemini-3.8-flash';
export const LOUISAGA_PROFILES = {
    freeStandard: {
        id: 'freeStandard',
        internalModel: LOUISAGA_DEFAULT_MODEL,
        provider: 'gemini',
        pool: 'default',
        cooldownMs: 20000,
        displayName: 'AI Standard',
        thinkingEnabled: false
    },
    freeAdvanced1: {
        id: 'freeAdvanced1',
        internalModel: LOUISAGA_ADVANCED_MODEL,
        provider: 'gemini',
        pool: 'advanced',
        cooldownMs: 60000,
        displayName: 'AI Pro',
        thinkingEnabled: false
    },
    proStandard: {
        id: 'proStandard',
        internalModel: LOUISAGA_ADVANCED_MODEL,
        provider: 'gemini',
        pool: 'advanced',
        cooldownMs: 60000,
        displayName: 'AI Reasoning Standard',
        thinkingEnabled: false
    },
    proAdvanced2: {
        id: 'proAdvanced2',
        internalModel: 'gemini-3.6-flash',
        provider: 'gemini',
        pool: 'gemini',
        cooldownMs: 4000,
        displayName: 'AI Reasoning Pro',
        thinkingEnabled: true
    },
    reasoningAdvance: {
        id: 'reasoningAdvance',
        internalModel: LOUISAGA_REASONING_MODEL,
        provider: 'gemini',
        pool: 'reasoning',
        cooldownMs: 4000,
        displayName: 'AI Reasoning Ultra',
        thinkingEnabled: true
    }
};

export let louisagaAdvancedMode = false;
export let louisagaReasoningAdvance = false;
export let louisagaAutoRouterMode = false;
export let louisagaDirectModel = null; // { id, provider, name, providerLabel, brand } | null

export function setLouisagaAdvancedMode(val) { louisagaAdvancedMode = val; }
export function setLouisagaReasoningAdvance(val) { louisagaReasoningAdvance = val; }
export function setLouisagaAutoRouterMode(val) { louisagaAutoRouterMode = Boolean(val); }
export function setLouisagaDirectModel(val) {
    if (val && typeof val === 'object' && val.id) {
        louisagaDirectModel = {
            id: String(val.id).trim(),
            provider: String(val.provider || '').trim(),
            name: String(val.name || val.id).trim(),
            providerLabel: String(val.providerLabel || val.provider || '').trim(),
            brand: String(val.brand || '').trim()
        };
    } else {
        louisagaDirectModel = null;
    }
}

export function isStaffUser(user) {
    if (!user) return false;
    if (typeof window !== 'undefined' && window.__extUserStaff === false) return false;
    const role = String(user.role || '').toLowerCase();
    return Boolean(
        role === 'admin' ||
        role === 'superadmin' ||
        role === 'contributor' ||
        role === 'ctv' ||
        user.email === EXT_ADMIN_EMAIL
    );
}

export function isAutoRouterAvailableForUser(user) {
    const cfg = cloudConfig.betaAutoRouter;
    if (!cfg || cfg.enabled !== true) return false;
    if (cfg.allowedScope === 'all') return true;
    if (!user) return false;
    const role = String(user.role || '').toLowerCase();
    const isStaff = Boolean(
        user.isUncapped ||
        role === 'admin' ||
        role === 'superadmin' ||
        role === 'contributor' ||
        role === 'ctv' ||
        user.email === EXT_ADMIN_EMAIL
    );
    if (cfg.allowedScope === 'staff_only') return isStaff;
    if (cfg.allowedScope === 'pro_only') return Boolean(user.isPro || isStaff);
    return false;
}

export function resolveLouisagaProfile(hasImages = false, isPro = false) {
    if (!isPro) {
        if (hasImages && louisagaAdvancedMode) {
            return { ...LOUISAGA_PROFILES.freeStandard, note: 'imageFallback' };
        }
        return louisagaAdvancedMode ? LOUISAGA_PROFILES.freeAdvanced1 : LOUISAGA_PROFILES.freeStandard;
    }
    if (louisagaReasoningAdvance) {
        return LOUISAGA_PROFILES.reasoningAdvance;
    }
    if (louisagaAdvancedMode) return LOUISAGA_PROFILES.proAdvanced2;
    return LOUISAGA_PROFILES.proStandard;
}

export function getAbstractModelName(modelId) {
    if (!modelId) return 'AI';
    if (modelId.includes('gemini-helium') || modelId.includes('helium')) return 'AI Reasoning Ultra';
    if (modelId.includes('gemini-4-hydrogen') || modelId.includes('hydrogen')) return 'AI Reasoning Ultra';
    if (modelId.includes('gemini-3.8-flash')) return 'AI Reasoning Ultra';
    if (modelId.includes('gemini-3.6-flash')) return 'AI Reasoning Pro';
    if (modelId.includes('flash-lite')) return 'AI Standard';
    return 'AI';
}

// === TINYMCE CODESAMPLE HELPER FUNCTIONS ===

export function normalizeCodeLanguage(lang, codeSnippet = '') {
    const raw = (lang || '').toLowerCase().trim();
    if (raw === 'cpp' || raw === 'c++' || raw === 'cplusplus') return 'cpp';
    if (raw === 'c') return 'c';
    if (raw === 'python' || raw === 'py' || raw === 'python3') return 'python';
    if (raw === 'pascal' || raw === 'pas') return 'pascal';
    if (raw === 'c#' || raw === 'csharp' || raw === 'cs') return 'csharp';
    if (raw === 'java') return 'java';
    if (raw === 'javascript' || raw === 'js' || raw === 'jsx' || raw === 'ts' || raw === 'typescript') return 'javascript';
    if (raw === 'html' || raw === 'xml' || raw === 'markup' || raw === 'svg') return 'markup';
    if (raw === 'css' || raw === 'scss' || raw === 'sass') return 'css';
    if (raw === 'php') return 'php';
    if (raw === 'ruby' || raw === 'rb') return 'ruby';
    if (raw === 'sql') return 'sql';

    if (codeSnippet) {
        if (/#include\s*[<"]|using\s+namespace\s+std|std::|cin\s*>>|cout\s*<</i.test(codeSnippet)) return 'cpp';
        if (/\bdef\s+\w+\s*\(|import\s+\w+|\bprint\s*\(|elif\b/i.test(codeSnippet)) return 'python';
        if (/\bprogram\s+\w+|\bbegin\b[\s\S]*\bend\b\.|\bwriteln\s*\(|\breadln\s*\(/i.test(codeSnippet)) return 'pascal';
        if (/\bpublic\s+class\s+\w+|\bSystem\.out\.print/i.test(codeSnippet)) return 'java';
        if (/\busing\s+System;|\bConsole\.Write/i.test(codeSnippet)) return 'csharp';
        if (/\bfunction\s*\w*\(|\bconst\s+\w+\s*=|console\.log/i.test(codeSnippet)) return 'javascript';
    }
    return 'cpp';
}

export function escapeCodeHtml(code) {
    if (!code) return '';
    return code
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export function formatAnswerToHtml(answerText) {
    if (!answerText) return '';
    let text = String(answerText).trim();

    const codeBlocks = [];
    text = text.replace(/```([a-zA-Z0-9_+#.-]*)\s*\n([\s\S]*?)```/g, (match, lang, code) => {
        const cleanCode = code.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
        if (!cleanCode) return '';
        const normalizedLang = normalizeCodeLanguage(lang, cleanCode);
        const escapedCode = escapeCodeHtml(cleanCode);
        const placeholder = `__CODESAMPLE_BLOCK_${codeBlocks.length}__`;
        codeBlocks.push(`<pre class="language-${normalizedLang}"><code>${escapedCode}</code></pre>`);
        return placeholder;
    });

    text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    let html = text.replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');

    for (let i = 0; i < codeBlocks.length; i++) {
        html = html.replace(`__CODESAMPLE_BLOCK_${i}__`, codeBlocks[i]);
    }
    return html;
}

export function stripAsterisks(text) {
    if (!text) return '';
    const protectedBlocks = [];

    // 1. Bảo vệ Code Blocks
    let processed = text.replace(/```[\s\S]*?```/g, (match) => {
        protectedBlocks.push(match);
        return `__CODE_BLOCK_${protectedBlocks.length - 1}__`;
    });

    // 2. Bảo vệ HTML <pre>...</pre>
    processed = processed.replace(/<pre[\s\S]*?<\/pre>/gi, (match) => {
        protectedBlocks.push(match);
        return `__PRE_BLOCK_${protectedBlocks.length - 1}__`;
    });

    // 3. Bảo vệ LaTeX Blocks
    processed = processed.replace(/\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\$\$[\s\S]*?\$\$|\$[^$\n]+\$/g, (match) => {
        protectedBlocks.push(match);
        return `__LATEX_BLOCK_${protectedBlocks.length - 1}__`;
    });

    // 4. Xóa dấu sao thừa ngoài các khối bảo vệ
    processed = processed.replace(/\*/g, '');

    // 5. Khôi phục lại toàn bộ khối bảo vệ
    processed = processed.replace(/__LATEX_BLOCK_(\d+)__/g, (_, idx) => protectedBlocks[parseInt(idx)]);
    processed = processed.replace(/__PRE_BLOCK_(\d+)__/g, (_, idx) => protectedBlocks[parseInt(idx)]);
    processed = processed.replace(/__CODE_BLOCK_(\d+)__/g, (_, idx) => protectedBlocks[parseInt(idx)]);

    return processed;
}

export function addDuration(date, duration) {
    const expires = new Date(date);
    if (duration === '1d') expires.setDate(expires.getDate() + 1);
    else if (duration === '1w') expires.setDate(expires.getDate() + 7);
    else if (duration === '1m') expires.setMonth(expires.getMonth() + 1);
    else if (duration === '1y') expires.setFullYear(expires.getFullYear() + 1);
    else return null;
    return expires;
}

/* javascript-obfuscator:disable */
export function extractHoidap247UsernameFromPage() {
    const selectors = [
        '.user-general .headAvatar + div p strong',
        '.user-general p strong',
        '.user-general strong',
        '.headAvatar ~ div strong',
        'a.h-login strong',
        'a.h-login',
        '.h-login'
    ];
    for (const selector of selectors) {
        const el = document.querySelector(selector);
        const text = (el?.getAttribute?.('title') || el?.textContent || '').trim();
        if (text) return text.replace(/\s+/g, ' ');
    }
    return '';
}
/* javascript-obfuscator:enable */

export async function getHoidap247UsernameFromActiveTab() {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id || !tab.url?.includes('hoidap247.com')) return '';
        const result = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: extractHoidap247UsernameFromPage
        });
        return result[0]?.result || '';
    } catch (e) {
        console.warn('getHoidap247UsernameFromActiveTab:', e);
        return '';
    }
}

export async function saveHoidap247Username(username) {
    if (!username) return;
    try {
        chrome.storage.local.set({ last_hd247_user: username });
    } catch (e) { }
}

// === LOAD SECRET KEYS (ZERO-TRUST) ===
export async function loadSecretKeys(mainFields) {
    apiKey = "server_backend_active";
    serverApiKey = "server_backend_active";
    const apiStatus = document.getElementById('apiKeyStatus');
    if (apiStatus) apiStatus.textContent = 'API Key: 🛡️ Cloudflare Zero-Trust Active';
}

// === LOAD REMOTE CONFIG FROM WORKER API ===
export async function loadCloudConfig(onConfigUpdated = null) {
    let featuresLock = null;
    let st = document.getElementById('statusText');
    try {
        if (st) st.textContent = 'Đang đồng bộ Cloud...';

        // Fetch config from Worker API (pre-parsed plain JSON)
        const res = await fetch(`${BACKEND_SERVER_URL}/api/v2/config/extension`);
        if (!res.ok) throw new Error(`Worker HTTP ${res.status}`);
        const json = await res.json();
        const data = json.config || {};

        // Apply selectors
        if (data.qBox) cloudConfig.selectors.qBox = data.qBox;
        if (data.qText) cloudConfig.selectors.qText = data.qText;
        if (data.imgBox) cloudConfig.selectors.imgBox = data.imgBox;
        if (data.imgList) cloudConfig.selectors.imgList = data.imgList;
        if (data.infoNode) cloudConfig.selectors.infoNode = data.infoNode;

        // Apply prompts
        if (data.promptWithImage) cloudConfig.prompts.withImage = data.promptWithImage;
        if (data.promptNoImage) cloudConfig.prompts.noImage = data.promptNoImage;
        if (data.promptInformaticsWithImage) cloudConfig.prompts.informaticsWithImage = data.promptInformaticsWithImage;
        if (data.promptInformaticsNoImage) cloudConfig.prompts.informaticsNoImage = data.promptInformaticsNoImage;
        if (data.promptAttendance) cloudConfig.prompts.attendance = data.promptAttendance;
        if (data.promptRewriteTerms) cloudConfig.prompts.rewriteTerms = data.promptRewriteTerms;

        // Apply other config fields
        if (data.injectionCode) cloudConfig.injectionCode = data.injectionCode;
        if (data.answerBlacklist) cloudConfig.answerBlacklist = data.answerBlacklist;
        if (data.fullDetectTexts) cloudConfig.fullDetectTexts = data.fullDetectTexts;
        if (data.fullDetectSelectors) cloudConfig.fullDetectSelectors = data.fullDetectSelectors;
        if (data.skipSubjects) cloudConfig.skipSubjects = data.skipSubjects;
        if (data.subjectDict) cloudConfig.subjectDict = data.subjectDict;
        if (data.uselessTextPatterns) cloudConfig.uselessTextPatterns = data.uselessTextPatterns;

        // Grade-Subject Map
        if (data.gradeSubjectMap) {
            try {
                const cloudMap = typeof data.gradeSubjectMap === 'string' ? JSON.parse(data.gradeSubjectMap) : data.gradeSubjectMap;
                for (const [grade, subjects] of Object.entries(cloudMap)) {
                    if (Array.isArray(subjects)) GRADE_SUBJECT_MAP[grade] = subjects;
                }
            } catch (e) { console.warn('Parse gradeSubjectMap error:', e); }
        }

        // AI Models Config
        try {
            const m = data.models;
            if (m && typeof m === 'object') {
                for (const [modelId, cfg] of Object.entries(m)) {
                    if (typeof cfg !== 'object' || !cfg) continue;
                    if (aiModelsConfig[modelId]) {
                        if (cfg.enabled !== undefined) aiModelsConfig[modelId].enabled = cfg.enabled;
                        if (cfg.freeAccess !== undefined) aiModelsConfig[modelId].freeAccess = cfg.freeAccess;
                        if (cfg.label) aiModelsConfig[modelId].label = cfg.label;
                        if (cfg.provider) aiModelsConfig[modelId].provider = cfg.provider;
                    } else {
                        aiModelsConfig[modelId] = { provider: cfg.provider || 'gemini', label: cfg.label || modelId, enabled: cfg.enabled !== false, freeAccess: cfg.freeAccess === true };
                    }
                }
            }
        } catch (e) { console.warn('Parse models error:', e); }

        louisagaMode = data.louisagaMode === true;
        cloudConfig.serverKeyType = data.serverKeyType || 'aistudio';
        if (data.backendUrl) {
            BACKEND_SERVER_URL = data.backendUrl;
        }

        await loadSecretKeys();
        apiKey = "server_backend_active";

        // Version comparator helper
        function compareSemVer(v1, v2) {
            if (!v1 || !v2) return 0;
            const clean1 = String(v1).replace(/^v/i, '').trim();
            const clean2 = String(v2).replace(/^v/i, '').trim();
            const p1 = clean1.split('.').map(n => parseInt(n, 10) || 0);
            const p2 = clean2.split('.').map(n => parseInt(n, 10) || 0);
            const maxLen = Math.max(p1.length, p2.length);
            for (let i = 0; i < maxLen; i++) {
                const num1 = p1[i] || 0;
                const num2 = p2[i] || 0;
                if (num1 > num2) return 1;
                if (num1 < num2) return -1;
            }
            return 0;
        }

        // 1. Update Notification Banner & Top-Right Header Button
        let unEnabled = false;
        let unMessage = '';
        let unLink = '';
        let unVersion = '';
        const unConfig = data.updateNotification;
        if (unConfig && typeof unConfig === 'object') {
            unEnabled = unConfig.enabled === true;
            unMessage = unConfig.message || '';
            unLink = unConfig.link || '';
            unVersion = unConfig.version || '';
        } else if (typeof unConfig === 'string') {
            try {
                const parsed = JSON.parse(unConfig);
                unEnabled = parsed.enabled === true;
                unMessage = parsed.message || '';
                unLink = parsed.link || '';
                unVersion = parsed.version || '';
            } catch (e) { }
        }

        const currentExtVer = (typeof chrome !== 'undefined' && chrome.runtime?.getManifest) ? chrome.runtime.getManifest().version : '2.0.1';
        const latestExtVer = unVersion || currentExtVer;

        // Sync Top-Right Header Update Button
        const headerUpdateBtn = document.getElementById('extHeaderUpdateBtn');
        const headerUpdateBadge = document.getElementById('extHeaderUpdateBadge');
        const tooltipCurVer = document.getElementById('extTooltipCurrentVer');
        const tooltipLatVer = document.getElementById('extTooltipLatestVer');
        const tooltipDesc = document.getElementById('extTooltipDesc');
        const tooltipDot = document.getElementById('extTooltipDot');
        const tooltipTitle = document.getElementById('extTooltipTitle');
        const extHeaderVer = document.getElementById('extHeaderVersion');

        if (extHeaderVer) extHeaderVer.textContent = `v${currentExtVer} • AI Powered`;
        if (tooltipCurVer) tooltipCurVer.textContent = `v${currentExtVer}`;
        if (tooltipLatVer) tooltipLatVer.textContent = `v${latestExtVer}`;

        const hasNewVersion = compareSemVer(latestExtVer, currentExtVer) > 0;
        if (hasNewVersion) {
            if (headerUpdateBtn) {
                headerUpdateBtn.classList.remove('is-dimmed');
                headerUpdateBtn.classList.add('is-pulsing');
                headerUpdateBtn.title = `Có bản cập nhật mới (v${latestExtVer})! Nhấn để tải về`;
                headerUpdateBtn.onclick = () => {
                    if (unLink) {
                        window.open(unLink, '_blank');
                    } else {
                        window.open('https://hoidap247.lethanhhung.id.vn/extension.zip', '_blank');
                    }
                };
            }
            if (headerUpdateBadge) headerUpdateBadge.style.display = 'inline-block';
            if (tooltipDot) tooltipDot.style.background = '#10b981';
            if (tooltipTitle) {
                tooltipTitle.textContent = 'CÓ BẢN MỚI CẦN CẬP NHẬT';
                tooltipTitle.style.color = '#34d399';
            }
            if (tooltipDesc) tooltipDesc.innerHTML = `Đã có bản <b style="color:#34d399;">v${latestExtVer}</b>. Nhấn vào nút để tải file zip cập nhật!`;
        } else {
            if (headerUpdateBtn) {
                headerUpdateBtn.classList.remove('is-pulsing');
                headerUpdateBtn.classList.add('is-dimmed');
                headerUpdateBtn.title = `Bạn đang ở bản mới nhất (v${currentExtVer})`;
                headerUpdateBtn.onclick = () => {
                    window.open(unLink || 'https://hoidap247.lethanhhung.id.vn/extension.zip', '_blank');
                };
            }
            if (headerUpdateBadge) headerUpdateBadge.style.display = 'none';
            if (tooltipDot) tooltipDot.style.background = '#64748b';
            if (tooltipTitle) {
                tooltipTitle.textContent = 'PHIÊN BẢN MỚI NHẤT';
                tooltipTitle.style.color = 'var(--text-secondary)';
            }
            if (tooltipDesc) tooltipDesc.textContent = 'Bạn đang sử dụng phiên bản mới nhất!';
        }

        // Update Notification Banner (Vàng / Đỏ) — CHỈ hiển thị khi thực sự có phiên bản mới hơn
        const banner = document.getElementById('updateBanner');
        if (banner) {
            if (hasNewVersion && unEnabled && unMessage) {
                const msgEl = document.getElementById('updateBannerMsg');
                if (msgEl) msgEl.textContent = '⚠️ ' + unMessage;

                const linkEl = document.getElementById('updateBannerLink');
                let safeUpdateLink = '';
                if (unLink) {
                    try {
                        let rawLink = unLink.trim();
                        if (!rawLink.startsWith('http://') && !rawLink.startsWith('https://')) {
                            rawLink = 'https://' + rawLink;
                        }
                        const parsedUpdateLink = new URL(rawLink);
                        if (parsedUpdateLink.protocol === 'https:' || parsedUpdateLink.protocol === 'http:') {
                            safeUpdateLink = parsedUpdateLink.href;
                        }
                    } catch (e) { }
                }
                if (safeUpdateLink && linkEl) {
                    linkEl.href = safeUpdateLink;
                    linkEl.style.display = 'inline-block';
                } else if (linkEl) {
                    linkEl.style.display = 'none';
                }
                banner.style.display = 'block';
            } else {
                banner.style.display = 'none';
            }
        }

        // 2. Broadcast Notification Banner
        let bnEnabled = false;
        let bnMessage = '';
        let bnType = 'info';
        const rawBc = data.broadcastNotification || data.systemBroadcast;
        if (rawBc && typeof rawBc === 'object') {
            bnEnabled = rawBc.enabled === true;
            bnMessage = rawBc.message || '';
            bnType = rawBc.type || 'info';
        } else if (typeof rawBc === 'string') {
            try {
                const parsed = JSON.parse(rawBc);
                bnEnabled = parsed.enabled === true;
                bnMessage = parsed.message || '';
                bnType = parsed.type || 'info';
            } catch (e) { }
        }

        const broadcastBanner = document.getElementById('broadcastBanner');
        if (broadcastBanner) {
            if (bnEnabled && bnMessage) {
                const bMsgEl = document.getElementById('broadcastBannerMsg');
                const bTagEl = document.getElementById('broadcastBannerTag');
                const bBarEl = document.getElementById('broadcastBannerBar');

                if (bMsgEl) bMsgEl.textContent = bnMessage;
                if (bnType === 'warning') {
                    broadcastBanner.style.background = 'rgba(245, 158, 11, 0.15)';
                    broadcastBanner.style.borderColor = 'rgba(245, 158, 11, 0.4)';
                    if (bTagEl) { bTagEl.textContent = '⚠️ CẢNH BÁO HỆ THỐNG'; bTagEl.style.color = '#fbbf24'; }
                    if (bBarEl) { bBarEl.style.background = '#f59e0b'; bBarEl.style.boxShadow = '0 0 10px #f59e0b'; }
                } else if (bnType === 'alert') {
                    broadcastBanner.style.background = 'rgba(239, 68, 68, 0.15)';
                    broadcastBanner.style.borderColor = 'rgba(239, 68, 68, 0.4)';
                    if (bTagEl) { bTagEl.textContent = '🚨 THÔNG BÁO KHẨN CẤP'; bTagEl.style.color = '#ef4444'; }
                    if (bBarEl) { bBarEl.style.background = '#ef4444'; bBarEl.style.boxShadow = '0 0 10px #ef4444'; }
                } else {
                    broadcastBanner.style.background = 'rgba(99, 102, 241, 0.15)';
                    broadcastBanner.style.borderColor = 'rgba(139, 92, 246, 0.4)';
                    if (bTagEl) { bTagEl.textContent = '📢 THÔNG BÁO TỪ ADMIN'; bTagEl.style.color = '#818cf8'; }
                    if (bBarEl) { bBarEl.style.background = '#818cf8'; bBarEl.style.boxShadow = '0 0 10px #818cf8'; }
                }
                broadcastBanner.style.display = 'block';
            } else {
                broadcastBanner.style.display = 'none';
            }
        }

        // 3. Features Lock
        featuresLock = {
            globalLock: false,
            lockMessage: '',
            lockTaskConfig: false,
            lockAutoVote: false,
            lockBypass: false,
            lockSmartFilter: false,
            lockDailyQuiz: false,
            lockGeometryDraw: false
        };
        const rawLocks = data.featuresLock;
        if (rawLocks && typeof rawLocks === 'object') {
            featuresLock = { ...featuresLock, ...rawLocks };
        } else if (typeof rawLocks === 'string') {
            try {
                const parsed = JSON.parse(rawLocks);
                featuresLock = { ...featuresLock, ...parsed };
            } catch (e) { }
        }
        if (data.betaGeometryDraw && typeof data.betaGeometryDraw === 'object') {
            cloudConfig.betaGeometryDraw = {
                ...cloudConfig.betaGeometryDraw,
                ...data.betaGeometryDraw,
                renderConfig: {
                    ...(cloudConfig.betaGeometryDraw?.renderConfig || {}),
                    ...(data.betaGeometryDraw.renderConfig || {})
                }
            };
        }
        if (data.betaAutoRouter && typeof data.betaAutoRouter === 'object') {
            cloudConfig.betaAutoRouter = {
                ...cloudConfig.betaAutoRouter,
                ...data.betaAutoRouter
            };
        }
        chrome.storage.local.set({
            extFeaturesLock: featuresLock,
            extBetaGeometryDraw: cloudConfig.betaGeometryDraw,
            extBetaAutoRouter: cloudConfig.betaAutoRouter
        });
        if (typeof window !== 'undefined' && typeof window.applyFeaturesLock === 'function') {
            window.applyFeaturesLock(featuresLock);
        }

        // 4. Plan Quotas
        if (data.planQuotas && typeof data.planQuotas === 'object') {
            const pq = data.planQuotas;
            if (pq.freeDailyLimit !== undefined) planQuotas.freeDailyLimit = parseInt(pq.freeDailyLimit);
            if (pq.freeDailyUsage !== undefined) planQuotas.freeDailyUsage = parseInt(pq.freeDailyUsage);
            if (pq.freeDailyCredits !== undefined) planQuotas.freeDailyUsage = parseInt(pq.freeDailyCredits);
            if (pq.freeAdvancedLimit !== undefined) planQuotas.freeAdvancedLimit = parseInt(pq.freeAdvancedLimit);
            if (pq.freeReasoningLimit !== undefined) planQuotas.freeReasoningLimit = parseInt(pq.freeReasoningLimit);
            if (pq.freeMaxLoops !== undefined) planQuotas.freeMaxLoops = parseInt(pq.freeMaxLoops);
            if (pq.proDailyLimit !== undefined) planQuotas.proDailyLimit = parseInt(pq.proDailyLimit);
            if (pq.proDailyUsage !== undefined) planQuotas.proDailyUsage = parseInt(pq.proDailyUsage);
            if (pq.proDailyCredits !== undefined) planQuotas.proDailyUsage = parseInt(pq.proDailyCredits);
            if (pq.proAdvancedLimit !== undefined) planQuotas.proAdvancedLimit = parseInt(pq.proAdvancedLimit);
            if (pq.proReasoningLimit !== undefined) planQuotas.proReasoningLimit = parseInt(pq.proReasoningLimit);
            if (pq.proMaxLoops !== undefined) planQuotas.proMaxLoops = parseInt(pq.proMaxLoops);
            if (pq.usageCostStandard !== undefined) planQuotas.usageCostStandard = parseInt(pq.usageCostStandard);
            if (pq.creditCostStandard !== undefined) planQuotas.usageCostStandard = parseInt(pq.creditCostStandard);
            if (pq.usageCostAdvanced !== undefined) planQuotas.usageCostAdvanced = parseInt(pq.usageCostAdvanced);
            if (pq.creditCostAdvanced !== undefined) planQuotas.usageCostAdvanced = parseInt(pq.creditCostAdvanced);
            if (pq.usageCostReasoning !== undefined) planQuotas.usageCostReasoning = parseInt(pq.usageCostReasoning);
            if (pq.creditCostReasoning !== undefined) planQuotas.usageCostReasoning = parseInt(pq.creditCostReasoning);
            if (pq.geometryUsageMultiplier !== undefined) planQuotas.geometryUsageMultiplier = parseFloat(pq.geometryUsageMultiplier);
            if (pq.creditCostVoteTim !== undefined) planQuotas.creditCostVoteTim = parseInt(pq.creditCostVoteTim);
            if (pq.creditCostVote !== undefined) planQuotas.creditCostVote = parseInt(pq.creditCostVote);
            if (pq.creditCostThank !== undefined) planQuotas.creditCostThank = parseInt(pq.creditCostThank);
            chrome.storage.local.set({ extPlanQuotas: planQuotas });
        }

        // 5. Terms & Privacy Config
        if (data.termsConfig && typeof data.termsConfig === 'object') {
            const tc = data.termsConfig;
            if (tc.version) termsConfig.version = tc.version;
            if (tc.title) termsConfig.title = tc.title;
            if (tc.content) termsConfig.content = tc.content;
            chrome.storage.local.set({ extTermsConfig: termsConfig });
        }

        if (st && (!featuresLock || !featuresLock.globalLock)) st.textContent = 'Sẵn sàng • Chờ khởi động';
        if (typeof onConfigUpdated === 'function') onConfigUpdated();
    } catch (e) {
        console.warn('loadCloudConfig error, fallback to local config:', e);
        if (st && (!featuresLock || !featuresLock.globalLock)) st.textContent = 'Sẵn sàng • Chờ khởi động';
        if (typeof onConfigUpdated === 'function') onConfigUpdated();
    }
}
