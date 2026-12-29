import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { DictBookMeta } from '../../../types/vocab';
import { parseActiveBookIds } from '../../../lib/dicts/dictLoader';
import { useBackInterceptor } from '../../../hooks/ui/useBackInterceptor';
import type { BookCategorySection, BookSelectorController } from './types';

function matchesBookQuery(book: DictBookMeta, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return (
    book.name.toLowerCase().includes(normalizedQuery) ||
    book.category.toLowerCase().includes(normalizedQuery) ||
    book.description.toLowerCase().includes(normalizedQuery)
  );
}

interface UseBookSelectorStateParams {
  catalog: DictBookMeta[];
  activeBookId: string;
  initialPreviewBookId?: string | null;
  installedSet: Set<string>;
  loadingBookId: string | null;
  onSelect: (book: DictBookMeta) => Promise<void>;
  onSelectBookUnits?: (book: DictBookMeta, unitIds: string[]) => Promise<void>;
  onSelectBooks?: (books: DictBookMeta[]) => Promise<void>;
  onClose: () => void;
}

export function useBookSelectorState({
  catalog,
  activeBookId,
  initialPreviewBookId,
  installedSet,
  loadingBookId,
  onSelect,
  onSelectBookUnits,
  onSelectBooks,
  onClose,
}: UseBookSelectorStateParams): BookSelectorController {
  const [category, setCategory] = useState<string>('全部');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [previewBook, setPreviewBook] = useState<DictBookMeta | null>(() => {
    if (!initialPreviewBookId) return null;
    return catalog.find((b) => b.id === initialPreviewBookId) ?? null;
  });

  // 解析当前正在学习的词书集合（兼容单本 / 多本逗号分隔 / 'all'）
  const activeBookSet = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    if (!parsed) return new Set(installedSet);
    return new Set(parsed);
  }, [activeBookId, installedSet]);

  const isMultiActive = useMemo(() => {
    const parsed = parseActiveBookIds(activeBookId);
    return !parsed || parsed.length > 1;
  }, [activeBookId]);

  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(activeBookSet));
  const [submittingMulti, setSubmittingMulti] = useState(false);

  useBackInterceptor(true, onClose);
  useBackInterceptor(Boolean(previewBook), () => setPreviewBook(null));

  const categories = useMemo(() => {
    const uniq = Array.from(new Set(catalog.map((b) => b.category)));
    return ['全部', ...uniq];
  }, [catalog]);

  const normalizedQuery = deferredQuery.trim().toLowerCase();

  const filtered = useMemo(
    () =>
      catalog.filter((book) => {
        if (category !== '全部' && book.category !== category) return false;
        return matchesBookQuery(book, normalizedQuery);
      }),
    [catalog, category, normalizedQuery]
  );

  // 移动端按分类分组（无「全部」标签；搜索时自动过滤并隐藏空分类）
  const sections = useMemo<BookCategorySection[]>(() => {
    const order: string[] = [];
    const map = new Map<string, DictBookMeta[]>();

    for (const book of catalog) {
      if (!matchesBookQuery(book, normalizedQuery)) continue;
      if (!map.has(book.category)) {
        order.push(book.category);
        map.set(book.category, []);
      }
      map.get(book.category)!.push(book);
    }

    return order.map((cat) => ({
      category: cat,
      books: map.get(cat)!,
    }));
  }, [catalog, normalizedQuery]);

  const allCatalogSelected = useMemo(
    () => catalog.length > 0 && catalog.every((b) => selectedIds.has(b.id)),
    [catalog, selectedIds]
  );

  const allFilteredSelected = useMemo(
    () => filtered.length > 0 && filtered.every((b) => selectedIds.has(b.id)),
    [filtered, selectedIds]
  );

  const toggleMultiMode = useCallback(() => {
    setMultiSelectMode((prev) => {
      const next = !prev;
      if (next) setSelectedIds(new Set(activeBookSet));
      return next;
    });
  }, [activeBookSet]);

  const toggleBookSelection = useCallback((bookId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  }, []);

  const toggleAllCatalog = useCallback(() => {
    if (allCatalogSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(catalog.map((b) => b.id)));
    }
  }, [allCatalogSelected, catalog]);

  const toggleBookGroup = useCallback((books: DictBookMeta[]) => {
    if (books.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const allSelected = books.every((b) => next.has(b.id));
      if (allSelected) {
        for (const b of books) next.delete(b.id);
      } else {
        for (const b of books) next.add(b.id);
      }
      return next;
    });
  }, []);

  const selectAllInstalled = useCallback(() => {
    setSelectedIds(new Set(installedSet));
  }, [installedSet]);

  const handleChoose = useCallback(
    async (book: DictBookMeta) => {
      await onSelect(book);
      onClose();
    },
    [onSelect, onClose]
  );

  const handleChooseUnits = useCallback(
    async (book: DictBookMeta, unitIds: string[]) => {
      if (onSelectBookUnits) {
        await onSelectBookUnits(book, unitIds);
      } else {
        await onSelect(book);
      }
      onClose();
    },
    [onSelectBookUnits, onSelect, onClose]
  );

  const handleConfirmMulti = useCallback(async () => {
    if (selectedIds.size === 0 || submittingMulti) return;
    const chosen = catalog.filter((b) => selectedIds.has(b.id));
    if (chosen.length === 0) return;
    setSubmittingMulti(true);
    try {
      if (onSelectBooks) {
        await onSelectBooks(chosen);
      } else if (chosen.length === 1) {
        await onSelect(chosen[0]);
      }
      onClose();
    } finally {
      setSubmittingMulti(false);
    }
  }, [selectedIds, submittingMulti, catalog, onSelectBooks, onSelect, onClose]);

  return {
    query,
    setQuery,
    category,
    setCategory,
    categories,
    filtered,
    sections,
    previewBook,
    setPreviewBook,
    activeBookSet,
    isMultiActive,
    multiSelectMode,
    selectedIds,
    submittingMulti,
    busy: submittingMulti || Boolean(loadingBookId),
    allCatalogSelected,
    allFilteredSelected,
    toggleMultiMode,
    toggleBookSelection,
    toggleAllCatalog,
    toggleBookGroup,
    selectAllInstalled,
    handleChoose,
    handleChooseUnits,
    handleConfirmMulti,
  };
}
