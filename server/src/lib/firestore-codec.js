const encoder = new TextEncoder();

export function toFirestoreValue(value) {
    if (value === null || value === undefined) return { nullValue: null };
    if (value instanceof Date) return { timestampValue: value.toISOString() };
    if (Array.isArray(value)) return { arrayValue: { values: value.map(toFirestoreValue) } };
    if (typeof value === 'string') return { stringValue: value };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'number') return Number.isInteger(value)
        ? { integerValue: String(value) }
        : { doubleValue: value };
    if (typeof value === 'object') return { mapValue: { fields: toFirestoreFields(value) } };
    return { stringValue: String(value) };
}

export function toFirestoreFields(data) {
    return Object.fromEntries(Object.entries(data || {}).map(([key, value]) => [key, toFirestoreValue(value)]));
}

export function fromFirestoreValue(value = {}) {
    if ('nullValue' in value) return null;
    if ('stringValue' in value) return value.stringValue;
    if ('booleanValue' in value) return value.booleanValue;
    if ('integerValue' in value) return Number(value.integerValue);
    if ('doubleValue' in value) return value.doubleValue;
    if ('timestampValue' in value) return value.timestampValue;
    if ('referenceValue' in value) return value.referenceValue;
    if ('bytesValue' in value) return value.bytesValue;
    if ('arrayValue' in value) return (value.arrayValue.values || []).map(fromFirestoreValue);
    if ('mapValue' in value) return fromFirestoreFields(value.mapValue.fields || {});
    return null;
}

export function fromFirestoreFields(fields = {}) {
    return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fromFirestoreValue(value)]));
}

export function firestoreDocumentToObject(document) {
    if (!document) return null;
    const fields = fromFirestoreFields(document.fields || {});
    return {
        id: document.name?.split('/').pop() || '',
        ...fields,
        createdAt: fields.createdAt || document.createTime || null,
        updatedAt: fields.updatedAt || document.updateTime || null
    };
}

export async function sha256Hex(value) {
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
    return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
