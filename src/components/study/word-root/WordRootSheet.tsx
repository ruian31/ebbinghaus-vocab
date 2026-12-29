import { useRef, useState } from 'react';
import { DEFAULT_AI_CONFIG } from '../../../lib/ai';
import { refreshNestedGlass } from '../../../lib/ui/motion';
import { DEFAULT_SHORTCUTS } from '../../../lib/ui/shortcuts';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import { useAnchoredModal } from '../../../hooks/ui/useAnchoredModal';
import { useGlassReady } from '../../../hooks/ui/useGlassReady';
import { useIsMobile } from '../../../hooks/ui/useIsMobile';
import { useMobileResizableSheet } from '../../../hooks/ui/useMobileResizableSheet';
import { DesktopWordRootModal } from './DesktopWordRootModal';
import { MobileWordRootSheet } from './MobileWordRootSheet';
import { useWordRootSession } from './useWordRootSession';
import type { WordRootSheetProps } from './types';

export function WordRootSheet({
  target,
  accent,
  activeBookId,
  catalog = [],
  installedSet,
  aiConfig = DEFAULT_AI_CONFIG,
  shortcuts = DEFAULT_SHORTCUTS,
  onWordAdded,
  onOpenAiSettings,
  onClose,
}: WordRootSheetProps) {
  const glass = useLiquidGlassEnabled();
  const isMobile = useIsMobile();
  const useWebGLModal = glass && !isMobile;
  const mobileGlass = glass && isMobile;

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [desktopEntered, setDesktopEntered] = useState(() => isMobile);
  const glassReady = useGlassReady(dialogRef, 180, undefined, useWebGLModal);

  useAnchoredModal({
    dialogRef,
    ready: useWebGLModal ? glassReady : true,
    fallbackY: useWebGLModal ? 0 : 16,
    disabled: isMobile,
    onEntered: () => {
      setDesktopEntered(true);
      if (useWebGLModal) refreshNestedGlass(dialogRef.current);
    },
  });

  const mobileSheet = useMobileResizableSheet({
    enabled: isMobile,
    storageKey: 'ebbinghaus-word-root-sheet-ratio-v1',
    minRatio: 0.46,
    defaultRatio: 0.68,
    maxRatio: 0.9,
    dismissRatio: 0.3,
    onClose,
  });

  const controller = useWordRootSession({
    target,
    accent,
    activeBookId,
    catalog,
    installedSet,
    aiConfig,
    shortcuts,
    sheetEntered: isMobile ? mobileSheet.hasEntered : desktopEntered,
    onWordAdded,
    onOpenAiSettings,
    onClose,
  });

  if (!isMobile) {
    return (
      <DesktopWordRootModal
        dialogRef={dialogRef}
        useWebGLModal={useWebGLModal}
        accent={accent}
        controller={controller}
        onClose={onClose}
        onOpenAiSettings={onOpenAiSettings}
      />
    );
  }

  return (
    <MobileWordRootSheet
      accent={accent}
      mobileGlass={mobileGlass}
      mobileSheet={mobileSheet}
      controller={controller}
      onClose={onClose}
      onOpenAiSettings={onOpenAiSettings}
    />
  );
}
