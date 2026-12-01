/** Hằng số dùng chung của Worker. Không chứa bí mật (bí mật nằm trong env/secret). */
export const FIREBASE_PROJECT_ID = 'extension-973b3';
// Web API key của Firebase là định danh công khai (có trong mọi client), không phải bí mật.
export const FIREBASE_API_KEY = 'AIzaSyCmS4n-NLhuxJK9Sov_WUjaH_tnNHVsqkA';
export const ADMIN_EMAIL = 'lehung14122610@gmail.com';

export const FREE_DAILY_LIMIT = 10;
export const PRO_REASONING_DAILY_LIMIT = 5;

// Giới hạn đầu vào
export const MAX_QUESTION_LENGTH = 10000;
export const MAX_CUSTOM_PROMPT_LENGTH = 500;
export const MAX_IMAGES = 5;
export const MAX_IMAGE_DATA_LENGTH = 2800000;
export const MAX_ATTENDANCE_DAILY = 50;
export const MAX_RELEASE_SIZE = 24 * 1024 * 1024; // KV giới hạn 25 MiB / value
export const MAX_REWRITE_CONTENT_LENGTH = 50000;
export const MAX_REWRITE_INSTRUCTION_LENGTH = 5000;
export const MAX_REFERRAL_REWARDS_PER_USER = 20;

export const ALLOWED_GRADES = new Set(['Chung', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'Lớp 1', 'Lớp 2', 'Lớp 3', 'Lớp 4', 'Lớp 5', 'Lớp 6', 'Lớp 7', 'Lớp 8', 'Lớp 9', 'Lớp 10', 'Lớp 11', 'Lớp 12', 'Đại học']);
export const ALLOWED_PROFILES = new Set(['auto', 'freeStandard', 'freeAdvanced1', 'freeAdvanced', 'proStandard', 'proAdvanced2', 'proAdvanced', 'reasoningAdvance', 'proReasoning', 'attendance', 'dailyQuiz']);

export const WEB_ORIGINS = [
    'https://extension-973b3.web.app',
    'https://extension-973b3.firebaseapp.com',
    'https://hoidap247automation.netlify.app',
    'https://hoidap247.lethanhhung.id.vn',
    'https://hoidap247.com',
    'https://www.hoidap247.com'
];
