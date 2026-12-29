import type { ActiveBookUnitsMap, DictBookMeta, DictUnitMeta } from '../../types/vocab';

export interface BookVolumeGroup {
  /** 完整分册名（如「必修 1」「七年级上册」「九年级全一册」） */
  volume: string;
  /** 左侧窄栏短标签（如「必修 1」「七上」「上册」） */
  railLabel: string;
  units: DictUnitMeta[];
  totalCount: number;
}

export function makeWordUnitKey(bookId: string, unitId: string): string {
  return `${bookId}::${unitId}`;
}

export function extractBookUnitIdsFromWord(
  wordUnitIds: string[] | undefined,
  bookId: string
): string[] {
  if (!wordUnitIds || wordUnitIds.length === 0) return [];
  const prefix = `${bookId}::`;
  const result: string[] = [];
  for (const key of wordUnitIds) {
    if (key.startsWith(prefix)) {
      const unitId = key.slice(prefix.length).trim();
      if (unitId) result.push(unitId);
    }
  }
  return result;
}

export function mergeWordUnitKeys(
  existing: string[] | undefined,
  additions: string[] | undefined
): string[] | undefined {
  const merged = new Set<string>();
  if (Array.isArray(existing)) {
    for (const k of existing) {
      const cleaned = typeof k === 'string' ? k.trim() : '';
      if (cleaned) merged.add(cleaned);
    }
  }
  if (Array.isArray(additions)) {
    for (const k of additions) {
      const cleaned = typeof k === 'string' ? k.trim() : '';
      if (cleaned) merged.add(cleaned);
    }
  }
  return merged.size > 0 ? Array.from(merged) : undefined;
}

export function removeBookUnitKeys(
  existing: string[] | undefined,
  bookId: string
): string[] | undefined {
  if (!existing || existing.length === 0) return undefined;
  const prefix = `${bookId}::`;
  const remaining = existing.filter((k) => !k.startsWith(prefix));
  return remaining.length > 0 ? remaining : undefined;
}

export function normalizeActiveBookUnits(raw: unknown): ActiveBookUnitsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: ActiveBookUnitsMap = {};
  for (const [rawBookId, rawUnitIds] of Object.entries(raw as Record<string, unknown>)) {
    const bookId = rawBookId.trim();
    if (!bookId || bookId === 'all' || bookId === 'none' || !Array.isArray(rawUnitIds)) {
      continue;
    }
    const cleanUnits = Array.from(
      new Set(
        rawUnitIds
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter(Boolean)
      )
    ).sort();
    if (cleanUnits.length > 0) {
      out[bookId] = cleanUnits;
    }
  }
  return out;
}

export function pruneActiveBookUnits(
  unitsMap: ActiveBookUnitsMap | undefined,
  allowedBookIds: Iterable<string>
): ActiveBookUnitsMap {
  const allowed = new Set(allowedBookIds);
  const normalized = normalizeActiveBookUnits(unitsMap);
  const next: ActiveBookUnitsMap = {};
  for (const [bookId, unitIds] of Object.entries(normalized)) {
    if (allowed.has(bookId) && unitIds.length > 0) {
      next[bookId] = unitIds;
    }
  }
  return next;
}

export function getBookSelectedUnitIds(
  bookId: string,
  activeBookUnits?: ActiveBookUnitsMap
): string[] {
  if (!bookId || !activeBookUnits) return [];
  const list = activeBookUnits[bookId];
  return Array.isArray(list) ? list : [];
}

/**
 * 更新某本词书的选中单元集合：
 * - unitIds 为空、null 或已全选该书全部单元时，自动归一化为删除该键（表示“整本学习”）。
 */
export function setBookSelectedUnitIds(
  current: ActiveBookUnitsMap | undefined,
  bookId: string,
  unitIds: string[] | null,
  totalBookUnits?: number
): ActiveBookUnitsMap {
  const next = normalizeActiveBookUnits(current);
  const clean = Array.from(
    new Set((unitIds || []).map((id) => id.trim()).filter(Boolean))
  ).sort();
  if (clean.length === 0 || (totalBookUnits && totalBookUnits > 0 && clean.length >= totalBookUnits)) {
    delete next[bookId];
  } else {
    next[bookId] = clean;
  }
  return next;
}

export function areActiveBookUnitsEqual(
  a: ActiveBookUnitsMap | undefined,
  b: ActiveBookUnitsMap | undefined
): boolean {
  const na = normalizeActiveBookUnits(a);
  const nb = normalizeActiveBookUnits(b);
  const keysA = Object.keys(na).sort();
  const keysB = Object.keys(nb).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (k !== keysB[i]) return false;
    const ua = na[k];
    const ub = nb[k];
    if (ua.length !== ub.length) return false;
    for (let j = 0; j < ua.length; j++) {
      if (ua[j] !== ub[j]) return false;
    }
  }
  return true;
}

/**
 * 生成学习范围稳定指纹（用于学习队列切换检测与加练队列持久化校验）：
 * - 当未限定单元时，直接返回 activeBookId 本身，完全兼容旧版持久化快照。
 */
export function buildStudyScopeKey(
  activeBookId: string,
  activeBookUnits?: ActiveBookUnitsMap
): string {
  const rawBook = (activeBookId || '').trim();
  if (!rawBook || rawBook === 'all' || rawBook === 'none') {
    return rawBook;
  }
  const normalized = normalizeActiveBookUnits(activeBookUnits);
  const bookIds = Array.from(
    new Set(
      rawBook
        .split(',')
        .map((id) => id.trim())
        .filter((id) => Boolean(id) && id !== 'none')
    )
  ).sort();

  const unitParts: string[] = [];
  for (const bId of bookIds) {
    const units = normalized[bId];
    if (units && units.length > 0) {
      unitParts.push(`${bId}:${units.join('+')}`);
    }
  }
  if (unitParts.length === 0) {
    return rawBook;
  }
  return `${rawBook}|${unitParts.join(';')}`;
}

export function hasBookUnits(book: DictBookMeta | null | undefined): boolean {
  return Boolean(book && Array.isArray(book.units) && book.units.length > 0);
}

function getVolumeRailLabel(volume: string): string {
  const trimmed = volume.trim();
  if (/^[一二三四五六]年级上册$/.test(trimmed)) return '上册';
  if (/^[一二三四五六]年级下册$/.test(trimmed)) return '下册';
  if (trimmed === '七年级上册') return '七上';
  if (trimmed === '七年级下册') return '七下';
  if (trimmed === '八年级上册') return '八上';
  if (trimmed === '八年级下册') return '八下';
  if (trimmed === '九年级全一册') return '全一册';
  return trimmed;
}

/**
 * 将词书的单元列表按「分册（volume）」分组（保持教材原本顺序）
 */
export function groupBookUnitsByVolume(book: DictBookMeta): BookVolumeGroup[] {
  const units = book.units || [];
  if (units.length === 0) return [];

  const order: string[] = [];
  const map = new Map<string, DictUnitMeta[]>();
  for (const u of units) {
    const vol = (u.volume || book.name).trim();
    if (!map.has(vol)) {
      order.push(vol);
      map.set(vol, []);
    }
    map.get(vol)!.push(u);
  }

  return order.map((volume) => {
    const list = map.get(volume)!;
    return {
      volume,
      railLabel: getVolumeRailLabel(volume),
      units: list,
      totalCount: list.reduce((sum, u) => sum + u.count, 0),
    };
  });
}

function getShortBookBaseName(bookName: string): string {
  // 例如「高一（必修 1-2）」->「高一」、「初一（七年级）」->「初一」
  const stripped = bookName.replace(/[（(][^）)]*[）)]/g, '').trim();
  return stripped || bookName;
}

/**
 * 格式化当前词书的单元范围短标题（用于学习页/词库页顶栏与词书卡片徽章）：
 * - 未选或全选 -> 原书名
 * - 恰好全选某一整册 -> 「高一 · 必修 1」/「小学一年级 · 上册」
 * - 仅选 1 个单元 -> 「高一 · 必修 1 Unit 1」/「初三 · Unit 1」
 * - 同一册内多选 -> 「高一 · 必修 1 · 2单元」
 * - 跨册多选 -> 「高一 · 3个单元」
 */
export function formatActiveBookScopeName(
  book: DictBookMeta,
  selectedUnitIds: string[]
): string {
  const units = book.units;
  if (!units || units.length === 0 || selectedUnitIds.length === 0) {
    return book.name;
  }

  const selectedSet = new Set(selectedUnitIds);
  const matched = units.filter((u) => selectedSet.has(u.id));
  if (matched.length === 0 || matched.length >= units.length) {
    return book.name;
  }

  const volumes = groupBookUnitsByVolume(book);
  const baseName = getShortBookBaseName(book.name);
  const isMultiVolume = volumes.length > 1;

  // 若恰好完整选中了某一个整册，直接以分册名展示（如「高一 · 必修 1」）
  const matchedFullVolumes = volumes.filter(
    (v) => v.units.length > 0 && v.units.every((u) => selectedSet.has(u.id))
  );
  if (
    matchedFullVolumes.length === 1 &&
    matched.length === matchedFullVolumes[0].units.length
  ) {
    const vol = matchedFullVolumes[0];
    const volText = isMultiVolume ? vol.railLabel.length <= 2 && /^[上下]册$/.test(vol.railLabel) ? vol.railLabel : vol.volume : vol.volume;
    return `${baseName} · ${volText}`;
  }

  if (matched.length === 1) {
    const single = matched[0];
    if (isMultiVolume && single.volume) {
      const volGroup = volumes.find((v) => v.volume === single.volume);
      const volLabel = volGroup
        ? /^[上下]册$/.test(volGroup.railLabel)
          ? volGroup.railLabel
          : volGroup.volume
        : single.volume;
      return `${baseName} · ${volLabel} ${single.name}`;
    }
    return `${baseName} · ${single.name}`;
  }

  const touchedVolumes = Array.from(new Set(matched.map((u) => u.volume || '')));
  if (isMultiVolume && touchedVolumes.length === 1 && touchedVolumes[0]) {
    const volGroup = volumes.find((v) => v.volume === touchedVolumes[0]);
    const volLabel = volGroup
      ? /^[上下]册$/.test(volGroup.railLabel)
        ? volGroup.railLabel
        : volGroup.volume
      : touchedVolumes[0];
    return `${baseName} · ${volLabel} (${matched.length}单元)`;
  }

  return `${baseName} · ${matched.length}单元`;
}

/**
 * 词书卡片上的单元能力徽章文案（如「2册 · 10单元」或「14单元」）
 */
export function getBookUnitsBadgeText(book: DictBookMeta): string | null {
  if (!book.units || book.units.length === 0) return null;
  const volumes = groupBookUnitsByVolume(book);
  if (volumes.length > 1) {
    return `${volumes.length}册 · ${book.units.length}单元`;
  }
  return `${book.units.length}单元`;
}

/**
 * 词书卡片上的「已选单元」简短徽章文案（如「必修 1 Unit 1」/「必修 1 全册」/「2单元」）
 */
export function formatSelectedUnitsChip(
  book: DictBookMeta,
  selectedUnitIds: string[]
): string | null {
  const units = book.units;
  if (!units || units.length === 0 || selectedUnitIds.length === 0) {
    return null;
  }
  const selectedSet = new Set(selectedUnitIds);
  const matched = units.filter((u) => selectedSet.has(u.id));
  if (matched.length === 0 || matched.length >= units.length) {
    return null;
  }
  const volumes = groupBookUnitsByVolume(book);
  const isMultiVolume = volumes.length > 1;

  const fullVols = volumes.filter(
    (v) => v.units.length > 0 && v.units.every((u) => selectedSet.has(u.id))
  );
  if (fullVols.length === 1 && matched.length === fullVols[0].units.length) {
    return `${fullVols[0].railLabel}全册`;
  }
  if (matched.length === 1) {
    const u = matched[0];
    if (isMultiVolume && u.volume) {
      const vg = volumes.find((v) => v.volume === u.volume);
      return `${vg?.railLabel ?? u.volume} ${u.name}`;
    }
    return u.name;
  }
  return `已选 ${matched.length} 单元`;
}

export function getSelectedUnitsWordCount(
  book: DictBookMeta,
  selectedUnitIds: string[]
): number {
  const units = book.units;
  if (!units || units.length === 0 || selectedUnitIds.length === 0) {
    return book.count;
  }
  const selectedSet = new Set(selectedUnitIds);
  const matched = units.filter((u) => selectedSet.has(u.id));
  if (matched.length === 0) return book.count;
  return matched.reduce((sum, u) => sum + u.count, 0);
}
