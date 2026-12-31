import type { DictBookMeta } from '../../types/vocab';

export interface AdminBookInfo {
  id: string;
  name: string;
  category: string;
}

const BUILTIN_BOOKS: Record<string, AdminBookInfo> = {
  'starter-core': {
    id: 'starter-core',
    name: '内置入门核心词',
    category: '入门内置',
  },
};

let cachedCatalogPromise: Promise<Record<string, AdminBookInfo>> | null = null;

export function loadAdminBookMap(): Promise<Record<string, AdminBookInfo>> {
  if (!cachedCatalogPromise) {
    cachedCatalogPromise = (async () => {
      const map: Record<string, AdminBookInfo> = { ...BUILTIN_BOOKS };
      try {
        const res = await fetch('/dicts/index.json', { cache: 'default' });
        if (res.ok) {
          const data = (await res.json()) as { books?: DictBookMeta[] } | DictBookMeta[];
          const list = Array.isArray(data) ? data : Array.isArray(data?.books) ? data.books : [];
          for (const book of list) {
            if (book?.id) {
              map[book.id] = {
                id: book.id,
                name: book.name || book.id,
                category: book.category || '词书',
              };
            }
          }
        }
      } catch {
        // 静默回退到原始 bookId
      }
      return map;
    })();
  }
  return cachedCatalogPromise;
}

export function resolveBookLabel(
  bookId: string | null | undefined,
  bookMap: Record<string, AdminBookInfo>
): string {
  const raw = String(bookId || '').trim();
  if (!raw || raw === 'none') return '未选词书';
  if (raw === 'all') return '全部已装词书混合';
  const ids = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) return '未选词书';
  return ids.map((id) => bookMap[id]?.name || id).join(' + ');
}
