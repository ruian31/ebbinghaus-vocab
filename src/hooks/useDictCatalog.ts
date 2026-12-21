import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DictBookMeta, UserSettings } from '../types/vocab';
import { notifyLocalDataChanged } from '../lib/db';
import {
  STARTER_BOOK,
  STARTER_BOOK_ID,
  backfillBookMetadataInDB,
  fetchDictCatalog,
  installBookIntoDB,
  refreshRemoteDictCatalog,
  uninstallBookFromDB,
} from '../lib/dictLoader';

export function useDictCatalog(
  settings: UserSettings,
  updateSettings: (partial: Partial<UserSettings>) => Promise<UserSettings>,
  onBookActivated?: () => void
) {
  const [catalog, setCatalog] = useState<DictBookMeta[]>([STARTER_BOOK]);
  const [loadingBookId, setLoadingBookId] = useState<string | null>(null);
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
    if (settings.activeBookId === 'all') {
      return {
        id: 'all',
        name: '全部已选词书',
        category: '混合学习',
        description: '合并复习所有已下载词书与自定义生词',
        count: 0,
        file: '',
      } as DictBookMeta;
    }
    return catalog.find((b) => b.id === settings.activeBookId) || STARTER_BOOK;
  }, [catalog, settings.activeBookId]);

  // 静默为当前已安装词书回填最新助记与例句（兼容老 IndexedDB 数据）
  useEffect(() => {
    if (activeBook.id === 'all') {
      for (const id of installedSet) {
        const found = catalog.find((b) => b.id === id);
        if (found) void backfillBookMetadataInDB(found);
      }
      return;
    }
    if (installedSet.has(activeBook.id)) {
      void backfillBookMetadataInDB(activeBook);
    }
  }, [activeBook, catalog, installedSet]);

  const selectBook = useCallback(
    async (book: DictBookMeta) => {
      setError(null);
      if (book.id === 'all') {
        await updateSettings({
          activeBookId: 'all',
          bookStateUpdatedAt: Date.now(),
        });
        notifyLocalDataChanged();
        onBookActivated?.();
        return;
      }

      const alreadyInstalled = installedSet.has(book.id);
      if (!alreadyInstalled && !book.builtIn) {
        setLoadingBookId(book.id);
        try {
          await installBookIntoDB(book);
        } catch (err) {
          setError(err instanceof Error ? err.message : '加载词书失败');
          setLoadingBookId(null);
          return;
        }
        setLoadingBookId(null);
      } else if (alreadyInstalled) {
        void backfillBookMetadataInDB(book);
      }

      const nextInstalled = Array.from(new Set([...installedSet, book.id]));
      await updateSettings({
        activeBookId: book.id,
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
        const nextActive =
          settings.activeBookId === bookId ? STARTER_BOOK_ID : settings.activeBookId;
        await updateSettings({
          installedBookIds: nextInstalled,
          activeBookId: nextActive,
          bookStateUpdatedAt: Date.now(),
        });
        notifyLocalDataChanged();
        onBookActivated?.();
      } finally {
        setLoadingBookId(null);
      }
    },
    [installedSet, settings.activeBookId, updateSettings, onBookActivated]
  );

  return {
    catalog,
    activeBook,
    installedSet,
    loadingBookId,
    error,
    selectBook,
    removeBook,
  };
}
