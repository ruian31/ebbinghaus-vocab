import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { DictBookMeta } from '../../../types/vocab';
import { parseActiveBookIds } from '../../../lib/dicts/dictLoader';
import { useBackInterceptor } from '../../../hooks/ui/useBackInterceptor';
import {
  MY_BOOKS_NAV_ID,
  type BookCategorySection,
  type BookSelectorController,
} from './types';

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

  const sections = useMemo<BookCategorySection[]>(() => {
    const order: string[] = [];
    const map = new Map<string, DictBookMeta[]>();

    for (const book of catalog) {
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
  }, [catalog]);

  const catalogCategories = useMemo(
    () => sections.map((s) => s.category),
    [sections]
  );

  // 已离线词书：当前在学置顶，其余按词库目录顺序
  const installedBooks = useMemo(() => {
    const list = catalog.filter((b) => installedSet.has(b.id));
    return list.sort((a, b) => {
      const aActive = activeBookSet.has(a.id) ? 0 : 1;
      const bActive = activeBookSet.has(b.id) ? 0 : 1;
      return aActive - bActive;
    });
  }, [catalog, installedSet, activeBookSet]);

  const [activeNav, setActiveNav] = useState<string>(() => {
    if (installedSet.size > 0) return MY_BOOKS_NAV_ID;
    return catalog[0]?.category ?? MY_BOOKS_NAV_ID;
  });

  // 若分类列表变化且当前导航无效，安全回退
  useEffect(() => {
    if (activeNav === MY_BOOKS_NAV_ID) return;
    if (catalogCategories.length > 0 && !catalogCategories.includes(activeNav)) {
      setActiveNav(installedBooks.length > 0 ? MY_BOOKS_NAV_ID : catalogCategories[0]);
    }
  }, [activeNav, catalogCategories, installedBooks.length]);

  const activeCategories = useMemo(() => {
    const set = new Set<string>();
    for (const book of catalog) {
      if (activeBookSet.has(book.id)) {
        set.add(book.category);
      }
    }
    return set;
  }, [catalog, activeBookSet]);

  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set(activeBookSet));
  const [submittingMulti, setSubmittingMulti] = useState(false);

  useBackInterceptor(true, onClose);
  useBackInterceptor(Boolean(previewBook), () => setPreviewBook(null));

  const normalizedQuery = deferredQuery.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!normalizedQuery) return [];
    return catalog.filter((book) => matchesBookQuery(book, normalizedQuery));
  }, [catalog, normalizedQuery]);

  const visibleBooks = useMemo(() => {
    if (normalizedQuery) return searchResults;
    if (activeNav === MY_BOOKS_NAV_ID) return installedBooks;
    return sections.find((s) => s.category === activeNav)?.books ?? [];
  }, [normalizedQuery, searchResults, activeNav, installedBooks, sections]);

  const allCatalogSelected = useMemo(
    () => catalog.length > 0 && catalog.every((b) => selectedIds.has(b.id)),
    [catalog, selectedIds]
  );

  const allVisibleSelected = useMemo(
    () => visibleBooks.length > 0 && visibleBooks.every((b) => selectedIds.has(b.id)),
    [visibleBooks, selectedIds]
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
    normalizedQuery,
    setQuery,
    activeNav,
    setActiveNav,
    catalogCategories,
    sections,
    installedBooks,
    searchResults,
    visibleBooks,
    activeCategories,
    previewBook,
    setPreviewBook,
    activeBookSet,
    isMultiActive,
    multiSelectMode,
    selectedIds,
    submittingMulti,
    busy: submittingMulti || Boolean(loadingBookId),
    allCatalogSelected,
    allVisibleSelected,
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
