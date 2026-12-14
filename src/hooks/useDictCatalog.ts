import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DictBookMeta, UserSettings } from '../types/vocab';
import {
  STARTER_BOOK,
  STARTER_BOOK_ID,
  fetchDictCatalog,
  installBookIntoDB,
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

  const selectBook = useCallback(
    async (book: DictBookMeta) => {
      setError(null);
      if (book.id === 'all') {
        await updateSettings({ activeBookId: 'all' });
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
      }

      const nextInstalled = Array.from(new Set([...installedSet, book.id]));
      await updateSettings({
        activeBookId: book.id,
        installedBookIds: nextInstalled,
      });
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
        });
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
