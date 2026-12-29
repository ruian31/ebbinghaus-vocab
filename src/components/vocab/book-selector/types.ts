import type {
  AccentType,
  ActiveBookUnitsMap,
  DictBookMeta,
  PlacementResult,
} from '../../../types/vocab';

export interface BookSelectorModalProps {
  catalog: DictBookMeta[];
  activeBookId: string;
  activeBookUnits?: ActiveBookUnitsMap;
  initialPreviewBookId?: string | null;
  accent: AccentType;
  installedSet: Set<string>;
  loadingBookId: string | null;
  batchProgress?: { done: number; total: number } | null;
  error: string | null;
  placementResult?: PlacementResult | null;
  onOpenPlacementTest?: (mode: 'quiz' | 'result') => void;
  onSelect: (book: DictBookMeta) => Promise<void>;
  onSelectBookUnits?: (book: DictBookMeta, unitIds: string[]) => Promise<void>;
  onSelectBooks?: (books: DictBookMeta[]) => Promise<void>;
  onRemove: (bookId: string) => Promise<void>;
  onClose: () => void;
}

export interface BookCategorySection {
  category: string;
  books: DictBookMeta[];
}

export interface BookSelectorController {
  query: string;
  setQuery: (val: string) => void;
  category: string;
  setCategory: (cat: string) => void;
  categories: string[];
  filtered: DictBookMeta[];
  sections: BookCategorySection[];
  previewBook: DictBookMeta | null;
  setPreviewBook: (book: DictBookMeta | null) => void;
  activeBookSet: Set<string>;
  isMultiActive: boolean;
  multiSelectMode: boolean;
  selectedIds: Set<string>;
  submittingMulti: boolean;
  busy: boolean;
  allCatalogSelected: boolean;
  allFilteredSelected: boolean;
  toggleMultiMode: () => void;
  toggleBookSelection: (bookId: string) => void;
  toggleAllCatalog: () => void;
  toggleBookGroup: (books: DictBookMeta[]) => void;
  selectAllInstalled: () => void;
  handleChoose: (book: DictBookMeta) => Promise<void>;
  handleChooseUnits: (book: DictBookMeta, unitIds: string[]) => Promise<void>;
  handleConfirmMulti: () => Promise<void>;
}

export const ALL_BOOKS_OPTION: DictBookMeta = {
  id: 'all',
  name: '全部已选词书',
  category: '混合学习',
  description: '',
  count: 0,
  file: '',
};

export interface CategoryVisual {
  railLabel: string;
  dot: string;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  精选入门: { railLabel: '精选入门', dot: 'bg-amber-500' },
  小学英语: { railLabel: '小学', dot: 'bg-emerald-500' },
  初中英语: { railLabel: '初中', dot: 'bg-green-500' },
  高中英语: { railLabel: '高中', dot: 'bg-sky-500' },
  大学四六级: { railLabel: '四六级', dot: 'bg-blue-500' },
  '考研 · 专四专八': { railLabel: '考研', dot: 'bg-indigo-500' },
  出国留学: { railLabel: '出国留学', dot: 'bg-purple-500' },
  '新概念 · 剑桥': { railLabel: '新概念', dot: 'bg-rose-500' },
  '实用 · 职场编程': { railLabel: '职场编程', dot: 'bg-cyan-500' },
};

export function getCategoryVisual(category: string): CategoryVisual {
  return CATEGORY_VISUALS[category] ?? { railLabel: category.slice(0, 4), dot: 'bg-blue-500' };
}
