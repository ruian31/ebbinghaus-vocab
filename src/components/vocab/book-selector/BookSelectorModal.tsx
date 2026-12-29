import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { useIsMobile } from '../../../hooks/ui/useIsMobile';
import { DesktopBookSelectorModal } from './DesktopBookSelectorModal';
import { MobileBookSelectorSheet } from './MobileBookSelectorSheet';
import { useBookSelectorState } from './useBookSelectorState';
import type { BookSelectorModalProps } from './types';

export function BookSelectorModal({
  catalog,
  activeBookId,
  activeBookUnits,
  initialPreviewBookId = null,
  accent,
  installedSet,
  loadingBookId,
  batchProgress,
  error,
  placementResult = null,
  onOpenPlacementTest,
  onSelect,
  onSelectBookUnits,
  onSelectBooks,
  onRemove,
  onClose,
}: BookSelectorModalProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();

  const controller = useBookSelectorState({
    catalog,
    activeBookId,
    initialPreviewBookId,
    installedSet,
    loadingBookId,
    onSelect,
    onSelectBookUnits,
    onSelectBooks,
    onClose,
  });

  if (isMobile) {
    return (
      <MobileBookSelectorSheet
        glass={glass}
        catalog={catalog}
        activeBookUnits={activeBookUnits}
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
      activeBookUnits={activeBookUnits}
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
