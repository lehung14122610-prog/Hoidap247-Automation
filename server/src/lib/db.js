import { FIREBASE_PROJECT_ID } from './constants.js';
import { createFirestoreService } from './firestore-service.js';
import { firestoreDocumentToObject } from './firestore-codec.js';
import { clampLimit } from './http.js';

/** Firestore client dùng chung (service account — đường truy cập đặc quyền duy nhất). */
export const firestore = createFirestoreService(FIREBASE_PROJECT_ID);

/** Phân trang một chiến lược: orderBy + startAfter. Trả về { items, nextCursor }. */
export async function listPage(env, collectionId, { orderField, url, filters = [], defaultLimit = 50, direction = 'DESCENDING' }) {
    const { docs, nextCursor } = await firestore.queryPage(env, collectionId, {
        orderField,
        direction,
        limit: clampLimit(url?.searchParams.get('limit'), defaultLimit),
        cursor: url?.searchParams.get('cursor') || null,
        filters
    });
    return { items: docs.map(firestoreDocumentToObject).filter(Boolean), nextCursor };
}
