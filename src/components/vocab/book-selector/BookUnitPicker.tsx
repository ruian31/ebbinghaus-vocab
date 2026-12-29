import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Download, Loader2, RotateCcw } from 'lucide-react';
import { GlassButton } from '@/components/liquid-glass';
import type { DictBookMeta, DictUnitMeta } from '../../../types/vocab';
import {
  formatActiveBookScopeName,
  getSelectedUnitsWordCount,
  groupBookUnitsByVolume,
} from '../../../lib/dicts/bookUnits';

interface BookUnitPickerProps {
  book: DictBookMeta;
  initialSelectedUnitIds: string[];
  isActiveBook: boolean;
  isInstalled: boolean;
  isLoadingAction: boolean;
  glass: boolean;
  isMobile: boolean;
  useWebGLChrome: boolean;
  mobileBottomPad?: number;
  onPreviewUnit: (unit: DictUnitMeta) => void;
  onChooseUnits: (book: DictBookMeta, unitIds: string[]) => Promise<void>;
  onChooseWholeBook: (book: DictBookMeta) => Promise<void>;
}

/**
 * 教材分册与单元选择器（左侧分册竖栏 + 右侧 Unit 列表 + 底部确认栏，桌面端与移动端共用）：
 * - 保持底层仍为同一本词书（避免多端数据拆分混乱），但按「册 -> Unit」清晰分层
 * - 支持一键「全选本册」（如仅背必修 1）、单选/多选任意 Unit、以及按单个 Unit 预览词表
 */
export function BookUnitPicker({
  book,
  initialSelectedUnitIds,
  isActiveBook,
  isInstalled,
  isLoadingAction,
  glass,
  isMobile,
  useWebGLChrome,
  mobileBottomPad = 0,
  onPreviewUnit,
  onChooseUnits,
  onChooseWholeBook,
}: BookUnitPickerProps) {
  const volumes = useMemo(() => groupBookUnitsByVolume(book), [book]);
  const allUnits = book.units || [];
  const hasMultipleVolumes = volumes.length > 1;

  const [selectedUnitIds, setSelectedUnitIds] = useState<Set<string>>(
    () => new Set(initialSelectedUnitIds)
  );

  // 自动定位到包含已选单元的第一个分册，否则停在第一册
  const resolveInitialVolume = () => {
    if (initialSelectedUnitIds.length > 0) {
      const firstMatch = volumes.find((v) =>
        v.units.some((u) => initialSelectedUnitIds.includes(u.id))
      );
      if (firstMatch) return firstMatch.volume;
    }
    return volumes[0]?.volume || '';
  };

  const [activeVolume, setActiveVolume] = useState<string>(resolveInitialVolume);
  const unitListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedUnitIds(new Set(initialSelectedUnitIds));
    setActiveVolume(resolveInitialVolume());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id]);

  const currentVolumeGroup = useMemo(
    () => volumes.find((v) => v.volume === activeVolume) ?? volumes[0] ?? null,
    [volumes, activeVolume]
  );

  const selectedList = useMemo(() => {
    if (selectedUnitIds.size === 0) return [];
    return allUnits.filter((u) => selectedUnitIds.has(u.id)).map((u) => u.id);
  }, [allUnits, selectedUnitIds]);

  const isWholeBookSelection =
    selectedList.length === 0 || selectedList.length >= allUnits.length;

  const selectedWordCount = useMemo(
    () =>
      isWholeBookSelection
        ? book.count
        : getSelectedUnitsWordCount(book, selectedList),
    [book, isWholeBookSelection, selectedList]
  );

  const summaryLabel = useMemo(() => {
    if (isWholeBookSelection) {
      return `整本全部`;
    }
    return formatActiveBookScopeName(book, selectedList);
  }, [book, isWholeBookSelection, selectedList]);

  const toggleUnit = (unitId: string) => {
    setSelectedUnitIds((prev) => {
      const next = new Set(prev);
      if (next.has(unitId)) next.delete(unitId);
      else next.add(unitId);
      return next;
    });
  };

  const toggleVolumeAll = (units: DictUnitMeta[]) => {
    if (units.length === 0) return;
    setSelectedUnitIds((prev) => {
      const next = new Set(prev);
      const allSelected = units.every((u) => next.has(u.id));
      if (allSelected) {
        for (const u of units) next.delete(u.id);
      } else {
        for (const u of units) next.add(u.id);
      }
      return next;
    });
  };

  const handleSelectVolume = (volume: string) => {
    setActiveVolume(volume);
    if (unitListRef.current) {
      unitListRef.current.scrollTop = 0;
    }
  };

  const handleConfirm = async () => {
    if (isWholeBookSelection) {
      await onChooseWholeBook(book);
    } else {
      await onChooseUnits(book, selectedList);
    }
  };

  const currentVolumeSelectedCount = currentVolumeGroup
    ? currentVolumeGroup.units.filter((u) => selectedUnitIds.has(u.id)).length
    : 0;
  const currentVolumeAllSelected = Boolean(
    currentVolumeGroup &&
      currentVolumeGroup.units.length > 0 &&
      currentVolumeSelectedCount === currentVolumeGroup.units.length
  );

  const initialSetKey = useMemo(
    () => [...initialSelectedUnitIds].sort().join(','),
    [initialSelectedUnitIds]
  );
  const draftSetKey = useMemo(
    () => (isWholeBookSelection ? '' : [...selectedList].sort().join(',')),
    [isWholeBookSelection, selectedList]
  );
  const isSameAsActive = isActiveBook && initialSetKey === draftSetKey;

  const confirmText = isLoadingAction
    ? isInstalled
      ? '同步单元中...'
      : '导入词书中...'
    : isSameAsActive
    ? isWholeBookSelection
      ? '继续学习整本'
      : '继续学习所选'
    : isWholeBookSelection
    ? isInstalled
      ? '学习整本'
      : '导入并学习整本'
    : isInstalled
    ? '学习所选单元'
    : '导入并学习所选';

  const dividerClass = glass
    ? 'border-black/[0.06] dark:border-white/[0.08]'
    : 'border-[var(--border-subtle)]';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Main Split Area: Left Volume Rail + Right Unit List */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {hasMultipleVolumes && (
          <div
            role="tablist"
            aria-label="教材分册"
            className={`no-scrollbar relative shrink-0 overflow-y-auto overscroll-contain border-r py-1.5 select-none ${
              isMobile ? 'w-[84px]' : 'w-[126px]'
            } ${
              glass
                ? 'border-black/[0.06] bg-black/[0.025] dark:border-white/[0.08] dark:bg-white/[0.025]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55'
            }`}
          >
            {volumes.map((vg) => {
              const active = currentVolumeGroup?.volume === vg.volume;
              const selectedInVol = vg.units.filter((u) => selectedUnitIds.has(u.id)).length;
              const allInVol = vg.units.length > 0 && selectedInVol === vg.units.length;

              return (
                <button
                  key={vg.volume}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectVolume(vg.volume)}
                  className={`relative flex w-full flex-col items-center justify-center gap-0.5 px-2 py-3 text-center transition-colors cursor-pointer ${
                    active
                      ? glass
                        ? 'bg-[#fbfcfe] font-semibold text-blue-600 dark:bg-[#191d27] dark:text-blue-400'
                        : 'bg-[var(--bg-surface)] font-semibold text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
                  }`}
                >
                  {active && (
                    <span
                      className={`absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full ${
                        glass ? 'bg-blue-600 dark:bg-blue-400' : 'bg-[var(--accent)]'
                      }`}
                    />
                  )}
                  <span className={`max-w-full truncate ${isMobile ? 'text-[12.5px]' : 'text-[13px]'}`}>
                    {isMobile ? vg.railLabel : vg.volume}
                  </span>
                  <span className="text-[10.5px] font-normal tabular-nums text-[var(--text-muted)]">
                    {vg.units.length}单元 · {vg.totalCount}词
                  </span>
                  {selectedInVol > 0 && (
                    <span
                      className={`mt-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-semibold tabular-nums ${
                        allInVol
                          ? glass
                            ? 'bg-blue-600 text-white'
                            : 'bg-[var(--accent)] text-white'
                          : 'bg-blue-500/15 text-blue-600 dark:bg-blue-400/20 dark:text-blue-300'
                      }`}
                    >
                      {allInVol ? '全册' : `${selectedInVol}/${vg.units.length}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Right Unit Checklist */}
        <div
          ref={unitListRef}
          style={{ contain: 'layout style' }}
          className="scroll-stable min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {currentVolumeGroup && (
            <>
              <div
                className={`sticky top-0 z-10 flex items-center justify-between gap-2 border-b px-3.5 py-2.5 sm:px-4 backdrop-blur-md ${dividerClass} ${
                  glass
                    ? isMobile
                      ? 'bg-[#fbfcfe]/94 dark:bg-[#151a24]/94'
                      : 'bg-white/92 dark:bg-[#191d27]/92'
                    : 'bg-[var(--bg-surface)]/95'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                      {currentVolumeGroup.volume}
                    </span>
                    <span className="shrink-0 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                      {currentVolumeGroup.units.length} 单元 · {currentVolumeGroup.totalCount} 词
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => toggleVolumeAll(currentVolumeGroup.units)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-medium active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                    currentVolumeAllSelected
                      ? 'bg-black/[0.06] text-[var(--text-secondary)] dark:bg-white/[0.1]'
                      : glass
                      ? 'bg-blue-500/12 text-blue-600 dark:bg-blue-400/18 dark:text-blue-300'
                      : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  }`}
                >
                  {currentVolumeAllSelected
                    ? hasMultipleVolumes
                      ? '取消本册'
                      : '取消全选'
                    : hasMultipleVolumes
                    ? '全选本册'
                    : '全选单元'}
                </button>
              </div>

              <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06] px-1 sm:px-2 py-1">
                {currentVolumeGroup.units.map((unit) => {
                  const checked = selectedUnitIds.has(unit.id);
                  return (
                    <div
                      key={unit.id}
                      role="checkbox"
                      aria-checked={checked}
                      tabIndex={0}
                      onClick={() => toggleUnit(unit.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleUnit(unit.id);
                        }
                      }}
                      className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 sm:px-3 transition-colors cursor-pointer ${
                        checked
                          ? 'bg-blue-500/[0.08] dark:bg-blue-400/[0.11]'
                          : 'hover:bg-black/[0.025] active:bg-black/[0.045] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                          checked
                            ? glass
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-black/20 bg-transparent dark:border-white/25'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" strokeWidth={2.8} />}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="shrink-0 text-[13.5px] font-semibold text-[var(--text-primary)]">
                            {unit.name}
                          </span>
                          <span className="shrink-0 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                            {unit.count} 词
                          </span>
                        </div>
                        {unit.subtitle && (
                          <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                            {unit.subtitle}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPreviewUnit(unit);
                        }}
                        title={`预览 ${unit.name} 词表`}
                        className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium active:scale-95 transition-[background-color,color,transform] cursor-pointer ${
                          glass
                            ? 'bg-black/[0.045] text-[var(--text-secondary)] hover:bg-black/[0.08] hover:text-[var(--text-primary)] dark:bg-white/[0.08] dark:hover:bg-white/[0.14]'
                            : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                        }`}
                      >
                        <BookOpen className="h-3 w-3 shrink-0" />
                        <span>词表</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Bottom Sticky Action Footer */}
      <div
        style={
          isMobile
            ? {
                paddingBottom: `calc(${Math.max(0, mobileBottomPad)}px + max(0.75rem, env(safe-area-inset-bottom)))`,
              }
            : undefined
        }
        className={`flex shrink-0 items-center justify-between gap-2.5 border-t px-4 py-2.5 sm:px-5 sm:py-3 ${dividerClass} ${
          glass
            ? isMobile
              ? 'bg-[#fbfcfe] dark:bg-[#151a24]'
              : 'bg-white dark:bg-[#191d27]'
            : 'bg-[var(--bg-surface)]'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
              {summaryLabel}
            </span>
            <span className="shrink-0 text-[11.5px] tabular-nums text-[var(--text-muted)]">
              · {selectedWordCount.toLocaleString()} 词
            </span>
          </div>
          {!isWholeBookSelection ? (
            <button
              type="button"
              onClick={() => setSelectedUnitIds(new Set())}
              className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              <RotateCcw className="h-2.5 w-2.5" />
              <span>重置为整本</span>
            </button>
          ) : (
            <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
              点击任意单元可单选或多选，也可点「{hasMultipleVolumes ? '全选本册' : '全选单元'}」
            </p>
          )}
        </div>

        {useWebGLChrome ? (
          <GlassButton
            size="md"
            material="tinted"
            disabled={isLoadingAction}
            icon={
              isLoadingAction ? (
                <Loader2 className="animate-spin" />
              ) : !isInstalled ? (
                <Download />
              ) : (
                <Check />
              )
            }
            iconPosition="start"
            onClick={() => void handleConfirm()}
            className="shrink-0 bg-blue-600 text-white"
          >
            {confirmText}
          </GlassButton>
        ) : (
          <button
            type="button"
            disabled={isLoadingAction}
            onClick={() => void handleConfirm()}
            className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 px-4 text-[13px] font-semibold text-white active:scale-95 disabled:opacity-50 transition-[opacity,transform] cursor-pointer ${
              glass
                ? 'rounded-full bg-blue-600 shadow-[0_4px_12px_rgba(37,99,235,0.28)]'
                : 'rounded-xl bg-[var(--accent)] hover:opacity-92'
            }`}
          >
            {isLoadingAction ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : !isInstalled ? (
              <Download className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.6} />
            )}
            <span>{confirmText}</span>
          </button>
        )}
      </div>
    </div>
  );
}
