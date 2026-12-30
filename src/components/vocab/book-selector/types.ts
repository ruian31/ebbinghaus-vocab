import type {
  AccentType,
  ActiveBookUnitsMap,
  DictBookMeta,
  PlacementResult,
} from '../../../types/vocab';

export const MY_BOOKS_NAV_ID = '__mine__';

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
  normalizedQuery: string;
  setQuery: (val: string) => void;
  /** 当前导航项：MY_BOOKS_NAV_ID 或某个分类名称 */
  activeNav: string;
  setActiveNav: (nav: string) => void;
  /** 词库中的所有分类（按目录顺序去重） */
  catalogCategories: string[];
  /** 每个分类对应的词书列表 */
  sections: BookCategorySection[];
  /** 当前已离线词书（当前在学置顶，其余按目录顺序） */
  installedBooks: DictBookMeta[];
  /** 跨全库搜索命中的词书列表 */
  searchResults: DictBookMeta[];
  /** 当前右侧视图展示的词书列表（搜索时为 searchResults，我的词书为 installedBooks，否则为对应分类） */
  visibleBooks: DictBookMeta[];
  /** 包含当前在学词书的分类集合（用于在侧栏显示极轻指示点） */
  activeCategories: Set<string>;
  previewBook: DictBookMeta | null;
  setPreviewBook: (book: DictBookMeta | null) => void;
  activeBookSet: Set<string>;
  isMultiActive: boolean;
  multiSelectMode: boolean;
  selectedIds: Set<string>;
  submittingMulti: boolean;
  busy: boolean;
  allCatalogSelected: boolean;
  allVisibleSelected: boolean;
  toggleMultiMode: () => void;
  toggleBookSelection: (bookId: string) => void;
  toggleAllCatalog: () => void;
  toggleBookGroup: (books: DictBookMeta[]) => void;
  selectAllInstalled: () => void;
  handleChoose: (book: DictBookMeta) => Promise<void>;
  handleChooseUnits: (book: DictBookMeta, unitIds: string[]) => Promise<void>;
  handleConfirmMulti: () => Promise<void>;
}

const CATEGORY_SHORT_LABELS: Record<string, string> = {
  精选入门: '精选入门',
  小学英语: '小学',
  初中英语: '初中',
  高中英语: '高中',
  大学四六级: '四六级',
  '考研 · 专四专八': '考研',
  出国留学: '出国留学',
  '新概念 · 剑桥': '新概念',
  '实用 · 职场编程': '职场编程',
};

export function getCategoryShortLabel(category: string): string {
  return CATEGORY_SHORT_LABELS[category] ?? category.slice(0, 4);
}
