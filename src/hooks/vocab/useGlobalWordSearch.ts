import { useEffect, useMemo, useState } from 'react';
import type { WordItem } from '../../types/vocab';
import {
  getLoadedGlobalSearchIndexSync,
  loadGlobalSearchIndex,
  searchGlobalWords,
  type GlobalWordSearchHit,
  type LoadedGlobalSearchIndex,
} from '../../lib/dicts/globalSearch';

interface UseGlobalWordSearchOptions {
  /** 是否需要启用跨书全库索引（开启后按需懒加载 /dicts/search-index.json 并常驻内存） */
  enabled: boolean;
  query: string;
  localWords: WordItem[];
  activeBookId: string;
  installedSet: Set<string>;
  excludeActiveBook?: boolean;
  limit?: number;
}

export function useGlobalWordSearch({
  enabled,
  query,
  localWords,
  activeBookId,
  installedSet,
  excludeActiveBook = false,
  limit = 60,
}: UseGlobalWordSearchOptions): {
  hits: GlobalWordSearchHit[];
  indexLoading: boolean;
  indexReady: boolean;
  indexedWordCount: number;
  indexedBookCount: number;
} {
  const [indexData, setIndexData] = useState<LoadedGlobalSearchIndex | null>(() =>
    getLoadedGlobalSearchIndexSync()
  );
  const [indexLoading, setIndexLoading] = useState(false);

  useEffect(() => {
    if (!enabled || indexData) return;
    const syncCached = getLoadedGlobalSearchIndexSync();
    if (syncCached) {
      setIndexData(syncCached);
      return;
    }

    let cancelled = false;
    setIndexLoading(true);
    void loadGlobalSearchIndex()
      .then((loaded) => {
        if (!cancelled) {
          setIndexData(loaded);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIndexLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, indexData]);

  const hits = useMemo(() => {
    if (!enabled || !query.trim()) return [];
    return searchGlobalWords(query, {
      localWords,
      indexEntries: indexData?.entries ?? [],
      activeBookId,
      installedBookIds: installedSet,
      excludeActiveBook,
      limit,
    });
  }, [
    enabled,
    query,
    localWords,
    indexData?.entries,
    activeBookId,
    installedSet,
    excludeActiveBook,
    limit,
  ]);

  return {
    hits,
    indexLoading,
    indexReady: Boolean(indexData),
    indexedWordCount: indexData?.entries.length ?? 0,
    indexedBookCount: indexData?.books.length ?? 0,
  };
}
