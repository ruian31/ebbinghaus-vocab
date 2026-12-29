import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { useIsMobile } from '../../../hooks/ui/useIsMobile';
import { DesktopBookSelectorModal } from './DesktopBookSelectorModal';
import { MobileBookSelectorSheet } from './MobileBookSelectorSheet';
import { useBookSelectorState } from './useBookSelectorState';
import type { BookSelectorModalProps } from './types';

export function BookSelectorModal({
  catalog,
  activeBookId,
  accent,
  installedSet,
  loadingBookId,
  batchProgress,
  error,
  placementResult = null,
  onOpenPlacementTest,
  onSelect,
  onSelectBooks,
  onRemove,
  onClose,
}: BookSelectorModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();

  const controller = useBookSelectorState({
    catalog,
    activeBookId,
    installedSet,
    loadingBookId,
    onSelect,
    onSelectBooks,
    onClose,
  });

  if (isMobile) {
    return (
      <MobileBookSelectorSheet
        glass={glass}
        catalog={catalog}
        accent={accent}
        installedSet={installedSet}
        loadingBookId={loadingBookId}
        batchProgress={batchProgress}
        error={error}
        placementResult={placementResult}
        controller={controller}
        onOpenPlacementTest={onOpenPlacementTest}
        onRemove={onRemove}
        onClose={onClose}
      />
    );
  }

  return (
    <DesktopBookSelectorModal
      glass={glass}
      catalog={catalog}
      activeBookId={activeBookId}
      accent={accent}
      installedSet={installedSet}
      loadingBookId={loadingBookId}
      batchProgress={batchProgress}
      error={error}
      placementResult={placementResult}
      controller={controller}
      onOpenPlacementTest={onOpenPlacementTest}
      onRemove={onRemove}
      onClose={onClose}
    />
  );
}
