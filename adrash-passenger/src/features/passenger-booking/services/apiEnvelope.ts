import { apiClient } from '@/api/client';
import type { ApiResponse, PaginationMeta } from '@/api/types';
import { AppError } from '../utils/errors';
export interface Page<T> { items: T[]; meta: PaginationMeta | null; }
function pickList<T>(data: unknown): T[] { if (Array.isArray(data)) return data as T[]; const obj = data as { items?: T[]; results?: T[]; data?: T[]; seats?: T[] } | null; return obj?.items ?? obj?.results ?? obj?.data ?? obj?.seats ?? []; }
function config(params?: Record<string, unknown>, signal?: AbortSignal, headers?: Record<string, string>) { return { ...(params ? { params } : {}), ...(signal ? { signal } : {}), ...(headers ? { headers } : {}) }; }
export async function getData<T>(url: string, params?: Record<string, unknown>, signal?: AbortSignal): Promise<T> { const res = await apiClient.get(url, config(params, signal)); const envelope = res.data as ApiResponse<T>; if (!envelope.success) throw new AppError(envelope.errors?.[0] ?? 'Request failed', 'API_ERROR'); return envelope.data; }
export async function getPage<T>(url: string, params?: Record<string, unknown>, signal?: AbortSignal): Promise<Page<T>> { const res = await apiClient.get(url, config(params, signal)); const envelope = res.data as ApiResponse<T[] | { items?: T[]; results?: T[]; data?: T[] }>; if (!envelope.success) throw new AppError(envelope.errors?.[0] ?? 'Request failed', 'API_ERROR'); return { items: pickList<T>(envelope.data), meta: envelope.meta }; }
/** For useInfiniteQuery. The live API sends `currentPage`; the docs say `page`. */
export function nextPage(last: { meta: PaginationMeta | null }): number | undefined {
    const page = last.meta?.currentPage ?? last.meta?.page;
    const total = last.meta?.totalPages;
    return page && total && page < total ? page + 1 : undefined;
}
/** Every item of a paginated list. */
export async function getAllPages<T>(fetchPage: (page: number) => Promise<Page<T>>): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; page <= 20; page++) {
        const res = await fetchPage(page);
        items.push(...res.items);
        if (res.items.length === 0 || page >= (res.meta?.totalPages ?? 1)) break;
    }
    return items;
}
export async function postData<T, B>(url: string, body: B, signal?: AbortSignal, headers?: Record<string, string>): Promise<T> { const res = await apiClient.post(url, body, config(undefined, signal, headers)); const envelope = res.data as ApiResponse<T>; if (!envelope.success) throw new AppError(envelope.errors?.[0] ?? 'Request failed', 'API_ERROR'); return envelope.data; }
export async function deleteData<T = void>(url: string, signal?: AbortSignal): Promise<T> { const res = await apiClient.delete(url, config(undefined, signal)); const envelope = res.data as ApiResponse<T>; if (envelope && !envelope.success) throw new AppError(envelope.errors?.[0] ?? 'Request failed', 'API_ERROR'); return envelope?.data ?? (undefined as T); }
