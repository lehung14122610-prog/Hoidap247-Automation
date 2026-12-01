/** Tiện ích khoá metric & ngày hạn mức (thuần hàm, dùng cả trong DO lẫn test). */

const PT_FORMAT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function ptParts(now) {
    const parts = {};
    for (const { type, value } of PT_FORMAT.formatToParts(new Date(now))) parts[type] = value;
    return parts;
}

/** Ngày hạn mức hiện tại (YYYY-MM-DD, giờ Thái Bình Dương). */
export function quotaDay(now = Date.now()) {
    const p = ptParts(now);
    return `${p.year}-${p.month}-${p.day}`;
}

/** Số giây đến 00:00 PT tiếp theo (xấp xỉ, sai lệch tối đa 1 giờ ở ngày chuyển DST). */
export function secondsUntilQuotaReset(now = Date.now()) {
    const p = ptParts(now);
    const elapsed = Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second);
    return Math.max(1, 86400 - elapsed);
}

/** Tên trường `${keyHash}_${model}` (ký tự lạ → `_`). */
export function metricField(keyHash, model) {
    return `${String(keyHash || '').replace(/[^a-zA-Z0-9]/g, '_')}_${String(model || '').replace(/[^a-zA-Z0-9]/g, '_')}`;
}
