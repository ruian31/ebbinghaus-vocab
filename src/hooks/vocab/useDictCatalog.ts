import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DictBookMeta, UserSettings } from '../../types/vocab';
import { notifyLocalDataChanged } from '../../lib/storage/db';
import {
  NO_BOOK_ID,
  STARTER_BOOK,
  STARTER_BOOK_ID,
  backfillBookMetadataInDB,
  fetchDictCatalog,
  installBookIntoDB,
  isNoBookSelected,
  parseActiveBookIds,
  refreshRemoteDictCatalog,
  serializeActiveBookIds,
  uninstallBookFromDB,
} from '../../lib/dicts/dictLoader';
import {
  formatActiveBookScopeName,
  getBookSelectedUnitIds,
  getSelectedUnitsWordCount,
  setBookSelectedUnitIds,
} from '../../lib/dicts/bookUnits';

export function useDictCatalog(
  settings: UserSettings,
  updateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>,
  onBookActivated?: () => void
) {
  const [catalog, setCatalog] = useState<DictBookMeta[]>([STARTER_BOOK]);
  const [loadingBookId, setLoadingBookId] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    fetchDictCatalog().then((list) => {
      if (mounted) setCatalog(list);
    });
    refreshRemoteDictCatalog().then((refreshed) => {
      if (mounted && refreshed) {
        setCatalog(refreshed.catalog);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const installedSet = useMemo(
    () => new Set([STARTER_BOOK_ID, ...(settings.installedBookIds || [])]),
    [settings.installedBookIds]
  );

  const activeBook = useMemo(() => {
    if (isNoBookSelected(settings.activeBookId)) {
      return {
        id: NO_BOOK_ID,
        name: '选择词书',
        category: '未选择',
        description: '挑选词书或先测词汇水平智能推荐',
        count: 0,
        file: '',
      } as DictBookMeta;
    }
    const selectedIds = parseActiveBookIds(settings.activeBookId);
    if (!selectedIds) {
      return {
        id: 'all',
        name: '全部已选词书',
        category: '混合学习',
        description: '合并复习所有已下载词书与自定义生词',
        count: 0,
        file: '',
      } as DictBookMeta;
    }
    if (selectedIds.length > 1) {
      const matched = selectedIds
        .map((id) => catalog.find((b) => b.id === id))
        .filter((b): b is DictBookMeta => Boolean(b));
      const firstBook = matched[0];
      const firstName = firstBook
        ? formatActiveBookScopeName(
            firstBook,
            getBookSelectedUnitIds(firstBook.id, settings.activeBookUnits)
          )
        : '多本词书';
      const totalCount = matched.reduce(
        (acc, b) =>
          acc + getSelectedUnitsWordCount(b, getBookSelectedUnitIds(b.id, settings.activeBookUnits)),
        0
      );
      return {
        id: serializeActiveBookIds(selectedIds),
        name: `${firstName} 等 ${selectedIds.length} 本`,
        category: '多书联合',
        description: `同时学习已勾选的 ${selectedIds.length} 本词书`,
        count: totalCount,
        file: '',
      } as DictBookMeta;
    }
    const found = catalog.find((b) => b.id === selectedIds[0]) || STARTER_BOOK;
    const selectedUnits = getBookSelectedUnitIds(found.id, settings.activeBookUnits);
    if (selectedUnits.length > 0 && found.units && found.units.length > 0) {
      return {
        ...found,
        name: formatActiveBookScopeName(found, selectedUnits),
        count: getSelectedUnitsWordCount(found, selectedUnits),
      };
    }
    return found;
  }, [catalog, settings.activeBookId, settings.activeBookUnits]);

  // 静默为当前已安装词书回填最新助记与例句（兼容老 IndexedDB 数据）
  useEffect(() => {
    const selectedIds = parseActiveBookIds(settings.activeBookId);
    if (!selectedIds) {
      for (const id of installedSet) {
        const found = catalog.find((b) => b.id === id);
        if (found) void backfillBookMetadataInDB(found);
      }
      return;
    }
    for (const id of selectedIds) {
      if (!installedSet.has(id)) continue;
      const found = catalog.find((b) => b.id === id);
      if (found) void backfillBookMetadataInDB(found);
    }
  }, [settings.activeBookId, catalog, installedSet]);

  const selectBook = useCallback(
    async (book: DictBookMeta): Promise<boolean> => {
      setError(null);
      if (book.id === 'all') {
        await updateSettings({
          activeBookId: 'all',
          bookStateUpdatedAt: Date.now(),
        });
        notifyLocalDataChanged();
        onBookActivated?.();
        return true;
      }

      const alreadyInstalled = installedSet.has(book.id);
      if (!alreadyInstalled && !book.builtIn) {
        setLoadingBookId(book.id);
        try {
          await installBookIntoDB(book);
        } catch (err) {
          setError(err instanceof Error ? err.message : '加载词书失败');
          setLoadingBookId(null);
          return false;
        }
        setLoadingBookId(null);
      } else if (alreadyInstalled) {
        void backfillBookMetadataInDB(book);
      }

      const nextInstalled = Array.from(new Set([...installedSet, book.id]));
      const nextBookUnits = setBookSelectedUnitIds(settings.activeBookUnits, book.id, null);
      await updateSettings({
        activeBookId: book.id,
        activeBookUnits: nextBookUnits,
        installedBookIds: nextInstalled,
        bookStateUpdatedAt: Date.now(),
      });
      notifyLocalDataChanged();
      onBookActivated?.();
      return true;
    },
    [installedSet, settings.activeBookUnits, updateSettings, onBookActivated]
  );

  const selectBookUnits = useCallback(
    async (book: DictBookMeta, unitIds: string[]): Promise<boolean> => {
      setError(null);
      if (!book.id || book.id === 'all') return false;

      const alreadyInstalled = installedSet.has(book.id);
      if (!alreadyInstalled && !book.builtIn) {
        setLoadingBookId(book.id);
        try {
          await installBookIntoDB(book);
        } catch (err) {
          setError(err instanceof Error ? err.message : '加载词书失败');
          setLoadingBookId(null);
          return false;
        }
        setLoadingBookId(null);
      } else if (alreadyInstalled && !book.builtIn) {
        // 确保旧版已装词书在切换单元前完成 unitIds 无损回填，避免队列瞬间为空
        setLoadingBookId(book.id);
        try {
          await backfillBookMetadataInDB(book);
        } finally {
          setLoadingBookId(null);
        }
      }

      const nextInstalled = Array.from(new Set([...installedSet, book.id]));
      const nextBookUnits = setBookSelectedUnitIds(
        settings.activeBookUnits,
        book.id,
        unitIds,
        book.units?.length
      );
      await updateSettings({
        activeBookId: book.id,
        activeBookUnits: nextBookUnits,
        installedBookIds: nextInstalled,
        bookStateUpdatedAt: Date.now(),
      });
      notifyLocalDataChanged();
      onBookActivated?.();
      return true;
    },
    [installedSet, settings.activeBookUnits, updateSettings, onBookActivated]
  );

  const selectBooks = useCallback(
    async (books: DictBookMeta[]) => {
      setError(null);
      const valid = books.filter((b) => b.id && b.id !== 'all');
      if (valid.length === 0) return;

      const toDownload = valid.filter((b) => !installedSet.has(b.id) && !b.builtIn);
      const alreadyInstalledBooks = valid.filter((b) => installedSet.has(b.id));
      for (const book of alreadyInstalledBooks) {
        void backfillBookMetadataInDB(book);
      }

      const newlyInstalled: string[] = [];
      if (toDownload.length > 0) {
        setBatchProgress({ done: 0, total: toDownload.length });
      }
      try {
        for (let i = 0; i < toDownload.length; i++) {
          const book = toDownload[i];
          setLoadingBookId(book.id);
          try {
            await installBookIntoDB(book);
            newlyInstalled.push(book.id);
            setBatchProgress({ done: i + 1, total: toDownload.length });
          } catch (err) {
            if (newlyInstalled.length > 0) {
              await updateSettings({
                installedBookIds: Array.from(new Set([...installedSet, ...newlyInstalled])),
                bookStateUpdatedAt: Date.now(),
              });
              notifyLocalDataChanged();
            }
            setError(err instanceof Error ? err.message : `加载《${book.name}》失败`);
            return;
          }
        }
      } finally {
        setLoadingBookId(null);
        setBatchProgress(null);
      }

      const nextInstalled = Array.from(
        new Set([...installedSet, ...newlyInstalled, ...valid.map((b) => b.id)])
      );
      const nextActive = serializeActiveBookIds(valid.map((b) => b.id));
      await updateSettings({
        activeBookId: nextActive,
        installedBookIds: nextInstalled,
        bookStateUpdatedAt: Date.now(),
      });
      notifyLocalDataChanged();
      onBookActivated?.();
    },
    [installedSet, updateSettings, onBookActivated]
  );

  const removeBook = useCallback(
    async (bookId: string) => {
      if (bookId === STARTER_BOOK_ID) return;
      setLoadingBookId(bookId);
      try {
        await uninstallBookFromDB(bookId);
        const nextInstalled = Array.from(installedSet).filter((id) => id !== bookId);
        const currentSelected = parseActiveBookIds(settings.activeBookId);
        let nextActive = settings.activeBookId;
        if (currentSelected && currentSelected.includes(bookId)) {
          const remaining = currentSelected.filter((id) => id !== bookId);
          nextActive = remaining.length > 0 ? serializeActiveBookIds(remaining) : STARTER_BOOK_ID;
        }
        const nextBookUnits = setBookSelectedUnitIds(settings.activeBookUnits, bookId, null);
        await updateSettings({
          installedBookIds: nextInstalled,
          activeBookId: nextActive,
          activeBookUnits: nextBookUnits,
          bookStateUpdatedAt: Date.now(),
        });
        notifyLocalDataChanged();
        onBookActivated?.();
      } finally {
        setLoadingBookId(null);
      }
    },
    [installedSet, settings.activeBookId, settings.activeBookUnits, updateSettings, onBookActivated]
  );

  return {
    catalog,
    activeBook,
    installedSet,
    loadingBookId,
    batchProgress,
    error,
    selectBook,
    selectBookUnits,
    selectBooks,
    removeBook,
  };
}
