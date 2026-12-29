import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, ChevronRight, Download, Loader2 } from 'lucide-react';
import { GlassButton, GlassTabs, type GlassTabOption } from '@/components/liquid-glass';
import type { DictBookMeta, DictUnitMeta } from '../../../types/vocab';
import {
  formatActiveBookScopeName,
  getSelectedUnitsWordCount,
  groupBookUnitsByVolume,
} from '../../../lib/dicts/bookUnits';
import { SPRING_SNAPPY } from '../../../lib/ui/motion';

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
 * 极简单列教材分册与单元选择器（桌面端与移动端共用）：
 * - 多册教材（上/下册、必修 1/2）使用顶部居中滑动胶囊切换，释放整行阅读宽度
 * - 单列舒展 Unit 列表：轻点行勾选单元，轻点右侧 › 进入该单元词表子页
 * - 全屏唯一主操作固定在右下角，避免多按钮决策冲突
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
  const [hasVolumeChanged, setHasVolumeChanged] = useState(false);
  const [volumeSlideDir, setVolumeSlideDir] = useState<1 | -1>(1);
  const [pillReady, setPillReady] = useState(false);
  const scopeId = useId();
  const unitListRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedUnitIds(new Set(initialSelectedUnitIds));
    setActiveVolume(resolveInitialVolume());
    setHasVolumeChanged(false);
    setPillReady(false);
    const timer = window.setTimeout(() => setPillReady(true), 210);
    return () => window.clearTimeout(timer);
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
    if (isWholeBookSelection) return '整本全部';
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

  const handleSelectVolume = (nextVolume: string) => {
    if (nextVolume === activeVolume) return;
    const prevIdx = volumes.findIndex((v) => v.volume === activeVolume);
    const nextIdx = volumes.findIndex((v) => v.volume === nextVolume);
    setVolumeSlideDir(nextIdx >= prevIdx ? 1 : -1);
    setHasVolumeChanged(true);
    setActiveVolume(nextVolume);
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
      ? '同步中...'
      : '导入中...'
    : isSameAsActive
    ? '继续学习'
    : isWholeBookSelection
    ? isInstalled
      ? '学习整本'
      : '获取并学习整本'
    : isInstalled
    ? '开始学习'
    : '获取并学习';

  const volumeTabOptions = useMemo<ReadonlyArray<GlassTabOption<string>>>(
    () =>
      volumes.map((vg) => {
        const selectedInVol = vg.units.filter((u) => selectedUnitIds.has(u.id)).length;
        return {
          value: vg.volume,
          'aria-label': vg.volume,
          label: (
            <span className="inline-flex items-center gap-1.5 leading-none">
              <span className="text-trim">{vg.volume}</span>
              {selectedInVol > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-blue-600 px-1 text-[10px] font-semibold tabular-nums text-white">
                  {selectedInVol}
                </span>
              )}
            </span>
          ),
        };
      }),
    [volumes, selectedUnitIds]
  );

  const dividerClass = glass
    ? 'border-black/[0.06] dark:border-white/[0.08]'
    : 'border-[var(--border-subtle)]';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Centered Volume Switcher (only for multi-volume books) */}
      {hasMultipleVolumes && (
        <div
          className={`flex shrink-0 items-center justify-center border-b px-4 py-2.5 sm:px-5 ${dividerClass}`}
        >
          {useWebGLChrome ? (
            <GlassTabs
              aria-label="切换分册"
              size="sm"
              value={currentVolumeGroup?.volume || volumes[0].volume}
              onValueChange={handleSelectVolume}
              options={volumeTabOptions}
              highlightClassName="bg-white dark:bg-[#3b475e] shadow-[0_1px_4px_rgba(15,23,42,0.1)]"
              className="[&_[role=radio]]:min-w-[116px] border border-black/[0.06] dark:border-white/[0.12] !bg-black/[0.045] dark:!bg-white/[0.08]"
            />
          ) : (
            <div
              role="tablist"
              aria-label="切换分册"
              className={`relative grid w-full max-w-[280px] grid-cols-2 items-center gap-0.5 rounded-full p-[3px] select-none ${
                glass
                  ? 'border border-black/[0.06] bg-black/[0.045] dark:border-white/[0.1] dark:bg-white/[0.08]'
                  : 'border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/85'
              }`}
            >
              {volumes.map((vg) => {
                const active = currentVolumeGroup?.volume === vg.volume;
                const selectedInVol = vg.units.filter((u) => selectedUnitIds.has(u.id)).length;
                return (
                  <button
                    key={vg.volume}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSelectVolume(vg.volume)}
                    className={`relative inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-semibold leading-none whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'text-[var(--text-primary)] dark:text-white'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {active &&
                      (pillReady || hasVolumeChanged ? (
                        <motion.span
                          layoutId={`volume-seg-pill-${scopeId}`}
                          transition={SPRING_SNAPPY}
                          className={`absolute inset-0 rounded-full ${
                            glass
                              ? 'bg-white shadow-[0_1px_4px_rgba(15,23,42,0.12)] dark:bg-white/16 dark:shadow-[0_1px_4px_rgba(0,0,0,0.35)]'
                              : 'bg-[var(--bg-surface)] shadow-xs'
                          }`}
                        />
                      ) : (
                        <span
                          className={`absolute inset-0 rounded-full ${
                            glass
                              ? 'bg-white shadow-[0_1px_4px_rgba(15,23,42,0.12)] dark:bg-white/16 dark:shadow-[0_1px_4px_rgba(0,0,0,0.35)]'
                              : 'bg-[var(--bg-surface)] shadow-xs'
                          }`}
                        />
                      ))}
                    <span className="relative z-10 text-trim">{vg.volume}</span>
                    {selectedInVol > 0 && (
                      <span
                        className={`relative z-10 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold tabular-nums ${
                          glass
                            ? 'bg-blue-600 text-white'
                            : 'bg-[var(--accent)] text-white'
                        }`}
                      >
                        {selectedInVol}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Single-Column Unit List */}
      <div
        ref={unitListRef}
        style={{ contain: 'layout style' }}
        className="scroll-stable min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {currentVolumeGroup && (
          <>
            {/* Quiet Sub-Header Row */}
            <div className="flex items-center justify-between gap-2 px-4 pt-3 pb-1.5 sm:px-5">
              <span className="text-[12px] font-medium tabular-nums text-[var(--text-muted)]">
                {hasMultipleVolumes
                  ? `${currentVolumeGroup.units.length} 个单元 · ${currentVolumeGroup.totalCount} 词`
                  : `${currentVolumeGroup.volume} · ${currentVolumeGroup.units.length} 个单元`}
              </span>
              <button
                type="button"
                onClick={() => toggleVolumeAll(currentVolumeGroup.units)}
                className="text-[12.5px] font-medium text-[var(--accent)] active:opacity-65 transition-opacity cursor-pointer"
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

            <motion.div
              key={currentVolumeGroup.volume}
              initial={hasVolumeChanged ? { opacity: 0, x: volumeSlideDir * 14 } : false}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="divide-y divide-black/[0.05] dark:divide-white/[0.06] pb-3"
            >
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
                    className={`flex items-center gap-3 px-4 py-3 sm:px-5 transition-colors cursor-pointer ${
                      checked
                        ? 'bg-blue-500/[0.06] dark:bg-blue-400/[0.09]'
                        : 'hover:bg-black/[0.02] active:bg-black/[0.04] dark:hover:bg-white/[0.03] dark:active:bg-white/[0.06]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color] duration-150 ${
                        checked
                          ? glass
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-[var(--accent)] bg-[var(--accent)] text-white'
                          : 'border-black/18 bg-transparent dark:border-white/25'
                      }`}
                    >
                      {checked && <Check className="h-3 w-3" strokeWidth={2.8} />}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span
                          className={`shrink-0 text-[14.5px] font-semibold transition-colors ${
                            checked
                              ? glass
                                ? 'text-blue-700 dark:text-blue-300'
                                : 'text-[var(--accent)]'
                              : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {unit.name}
                        </span>
                        {unit.subtitle && (
                          <span className="truncate text-[13px] text-[var(--text-muted)]">
                            {unit.subtitle}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onPreviewUnit(unit);
                      }}
                      title={`查看 ${unit.name} 词表`}
                      aria-label={`查看 ${unit.name} 词表`}
                      className="-mr-1.5 inline-flex h-8 shrink-0 items-center gap-0.5 rounded-full px-2 text-[12px] tabular-nums text-[var(--text-muted)] hover:bg-black/[0.05] hover:text-[var(--text-primary)] active:scale-95 transition-[background-color,color,transform] dark:hover:bg-white/[0.08] cursor-pointer"
                    >
                      <span>{unit.count} 词</span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-65" />
                    </button>
                  </div>
                );
              })}
            </motion.div>
          </>
        )}
      </div>

      {/* Minimal Single-Action Bottom Bar */}
      <div
        style={
          isMobile
            ? {
                paddingBottom: `calc(${Math.max(0, mobileBottomPad)}px + max(0.75rem, env(safe-area-inset-bottom)))`,
              }
            : undefined
        }
        className={`flex shrink-0 items-center justify-between gap-3 border-t px-4 py-2.5 sm:px-5 sm:py-3 ${dividerClass} ${
          glass
            ? isMobile
              ? 'bg-[#fbfcfe] dark:bg-[#151a24]'
              : 'bg-white dark:bg-[#191d27]'
            : 'bg-[var(--bg-surface)]'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
            {summaryLabel}
          </span>
          <span className="shrink-0 text-[12px] tabular-nums text-[var(--text-muted)]">
            {selectedWordCount.toLocaleString()} 词
          </span>
          {!isWholeBookSelection && (
            <button
              type="button"
              onClick={() => setSelectedUnitIds(new Set())}
              className="shrink-0 text-[12px] font-medium text-[var(--accent)] active:opacity-65 cursor-pointer"
            >
              清空
            </button>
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
