import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { useLiquidGlassEnabled } from '../../../lib/ui/liquidGlassMode';
import type {
  AccentType,
  AiMnemonicConfig,
  AiMnemonicStyle,
  ReviewRating,
  ShortcutMap,
  StudyMode,
  WordItem,
} from '../../../types/vocab';
import { triggerHapticSelection } from '../../../lib/platform/native';
import type { SpellingResultSummary } from '../../../lib/learning/spelling';
import type { CardDragContext, CardExitTransition } from '../../../hooks/study/useStudySession';
import {
  FLASHCARD_HEIGHT_CLASS,
  Flashcard,
  type CardBorderEmphasis,
  type CardTone,
} from './Flashcard';
import type { SpellInputBridge } from '../modes/SpellingPractice';
import { SwipeGestureHint, type SwipeHintDirection } from './SwipeGestureHint';
import type { WordDetailTab } from '../word-root';

interface FlashcardDeckProps {
  upcomingDeck: WordItem[];
  completedCount: number;
  totalCount: number;
  revealed: boolean;
  studyMode?: StudyMode;
  spellingSummary?: SpellingResultSummary | null;
  spellInputBridge?: SpellInputBridge;
  accent: AccentType;
  shortcuts: ShortcutMap;
  hoveredRating: ReviewRating | null;
  hoveredMaster?: boolean;
  showSwipeHint?: boolean;
  onDismissSwipeHint?: () => void;
  lastExitTransition: CardExitTransition | null;
  lastUndoEventId?: number;
  onExitTransitionComplete?: (id: string) => void;
  onUndoAnimationComplete?: (eventId: number) => void;
  onReveal: () => void;
  onSpellingComplete?: (summary: SpellingResultSummary) => void;
  onSpellingAutoAdvance?: (summary: SpellingResultSummary) => void;
  onSpellingSkip?: (summary: SpellingResultSummary) => void;
  onRate: (rating: ReviewRating, dragContext?: CardDragContext) => Promise<void>;
  onMaster?: () => void;
  onHoverMaster?: (hovering: boolean) => void;
  onDragPillVisibleChange?: (visible: boolean) => void;
  onSpeak: () => void;
  onToggleAccent: () => void;
  onSelectMnemonicIndex: (wordId: string, nextIndex: number) => Promise<void>;
  onAppendMnemonic: (wordId: string, text: string) => Promise<void>;
  onAppendMnemonics?: (wordId: string, texts: string[]) => Promise<void>;
  onEditMnemonicAt: (wordId: string, index: number, text: string) => Promise<void>;
  aiConfig?: AiMnemonicConfig;
  onUpdateAiStyles?: (styles: AiMnemonicStyle[]) => Promise<void>;
  onOpenAiSettings?: () => void;
  onLookupWord?: (word: string, knownWord?: WordItem, initialTab?: WordDetailTab) => void;
}

const LAYER_STYLE = [
  { y: 0, scale: 1, opacity: 1, z: 30 },
  { y: 12, scale: 0.96, opacity: 0.96, z: 20 },
  { y: 23, scale: 0.92, opacity: 0.82, z: 10 },
  { y: 33, scale: 0.88, opacity: 0.58, z: 5 },
] as const;

const DRAG_COMMIT_DISTANCE = 84;
const DRAG_FLICK_DISTANCE = 38;
const DRAG_FLICK_VELOCITY = 0.42;

const RATING_TONE: Record<ReviewRating, CardTone> = {
  1: 'error',
  2: 'warn',
  3: 'info',
  4: 'success',
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * C² 连续的非对称钟形曲线（起止位置与速度均为 0，高点微悬停后柔缓归位），
 * 避免传统分段关键帧在折返点产生速度突变的机械感。
 */
function smoothPeekBell(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  const shaped = Math.pow(t, 0.86);
  const s = Math.sin(Math.PI * shaped);
  return s * s;
}

interface OutgoingCardLayerProps {
  item: CardExitTransition;
  studyMode: StudyMode;
  accent: AccentType;
  shortcuts: ShortcutMap;
  onTuckLanded: () => void;
  onComplete: (id: string) => void;
}

function OutgoingCardLayer({
  item,
  studyMode,
  accent,
  shortcuts,
  onTuckLanded,
  onComplete,
}: OutgoingCardLayerProps) {
  const topCardRef = useRef<HTMLDivElement | null>(null);
  const underCardRef = useRef<HTMLDivElement | null>(null);
  const onTuckLandedRef = useRef(onTuckLanded);
  const onCompleteRef = useRef(onComplete);
  onTuckLandedRef.current = onTuckLanded;
  onCompleteRef.current = onComplete;

  useLayoutEffect(() => {
    const topEl = topCardRef.current;
    if (!topEl) return;

    let cancelled = false;
    const animations: Animation[] = [];
    const finish = () => {
      if (!cancelled) {
        onCompleteRef.current(item.id);
      }
    };

    if (prefersReducedMotion()) {
      topEl.style.zIndex = '40';
      const anim = topEl.animate(
        [
          { opacity: 1, transform: 'scale(1)' },
          { opacity: 0, transform: 'scale(0.985)' },
        ],
        { duration: 120, easing: 'ease-out', fill: 'forwards' }
      );
      animations.push(anim);
      anim.onfinish = finish;
      return () => {
        cancelled = true;
        animations.forEach((a) => a.cancel());
      };
    }

    const drag = item.dragContext;

    // === TOSS OFF SCREEN (unified right-exit trajectory for both button tap & swipe) ===
    if (item.outcome === 'toss') {
      topEl.style.zIndex = '40';
      const sx = drag ? drag.fromX : 0;
      const sy = drag ? drag.fromY : 0;
      const srot = drag ? drag.fromRot : 0;
      const speedBoost = drag ? Math.min(80, Math.abs(drag.velocityX) * 70) : 0;
      const duration = drag ? Math.max(185, 255 - speedBoost) : 275;
      const endX = Math.max(440, sx + 320);
      const endY = -36;
      const endRot = 15;

      const anim = topEl.animate(
        [
          {
            transform: `translate3d(${sx}px, ${sy}px, 0) rotate(${srot}deg) scale(1)`,
            opacity: 1,
          },
          {
            transform: `translate3d(${endX}px, ${endY}px, 0) rotate(${endRot}deg) scale(0.95)`,
            opacity: 0,
          },
        ],
        {
          duration,
          easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
          fill: 'forwards',
        }
      );
      animations.push(anim);
      anim.onfinish = finish;

      return () => {
        cancelled = true;
        animations.forEach((a) => a.cancel());
      };
    }

    // === TUCK BACK BEHIND THE DECK (unified lateral elliptical arc for both button tap & swipe) ===
    const underEl = underCardRef.current;
    const cardWidth = topEl.offsetWidth || 360;
    const backIdx = Math.min(
      Math.max(1, item.nextDeckLength - 1),
      LAYER_STYLE.length - 1
    );
    const backCfg = LAYER_STYLE[backIdx];

    const dir = drag ? (drag.fromX <= 0 ? -1 : 1) : -1;
    const baseApex = Math.min(225, Math.max(148, cardWidth * 0.44));
    const startX = drag ? drag.fromX : 0;
    const startY = drag ? drag.fromY : 0;
    const startRot = drag ? drag.fromRot : 0;
    const velBoost = drag ? Math.min(45, Math.abs(drag.velocityX) * 38) : 0;
    const apexX = dir * Math.min(255, Math.max(baseApex, Math.abs(startX) + 28 + velBoost));
    const apexY = startY * 0.4 + 18;
    const apexRot = dir * 7.5;
    const midX = apexX * 0.44;
    const midY = backCfg.y + 16;
    const midRot = dir * 2.2;
    const duration = drag ? 340 : 355;
    const apexOffset = drag ? 0.32 : 0.36;
    const midOffset = drag ? 0.68 : 0.70;

    const endY = item.soloCard ? 0 : backCfg.y;
    const endScale = item.soloCard ? 1 : backCfg.scale;
    const apexScale = 0.905;
    const midScale = (apexScale + endScale) * 0.5;

    const motionKeyframes: Keyframe[] = [
      {
        offset: 0,
        transform: `translate3d(${startX}px, ${startY}px, 0) rotate(${startRot}deg) scale(1)`,
        easing: 'cubic-bezier(0.25, 0.46, 0.45, 0.94)',
      },
      {
        offset: apexOffset,
        transform: `translate3d(${apexX}px, ${apexY}px, 0) rotate(${apexRot}deg) scale(${apexScale})`,
        easing: 'cubic-bezier(0.32, 0.05, 0.25, 1)',
      },
      {
        offset: midOffset,
        transform: `translate3d(${midX}px, ${midY}px, 0) rotate(${midRot}deg) scale(${midScale})`,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
      {
        offset: 1,
        transform: `translate3d(0, ${endY}px, 0) rotate(0deg) scale(${endScale})`,
      },
    ];

    topEl.style.zIndex = '40';

    if (item.soloCard || !underEl) {
      // Solo card: smooth arc out & gentle dissolve back into the refreshed front card
      const topAnim = topEl.animate(
        motionKeyframes.map((kf, idx) => ({
          ...kf,
          opacity: idx <= 1 ? 1 : idx === 2 ? 0.55 : 0,
        })),
        { duration, fill: 'forwards' }
      );
      animations.push(topAnim);
      topAnim.onfinish = finish;
      return () => {
        cancelled = true;
        animations.forEach((a) => a.cancel());
      };
    }

    // Both layers share the exact GPU transform timeline; synchronized optical crossfade
    // around the outer elliptical apex eliminates any 1-frame z-index pop or clipping.
    underEl.style.zIndex = '2';

    const fadeStart = Math.max(0.18, apexOffset - 0.06);
    const fadeEnd = Math.min(0.62, apexOffset + 0.14);
    const underReveal = Math.max(0.12, fadeStart - 0.06);

    const topMove = topEl.animate(motionKeyframes, { duration, fill: 'forwards' });
    const topOpacity = topEl.animate(
      [
        { offset: 0, opacity: 1 },
        { offset: fadeStart, opacity: 1, easing: 'ease-in-out' },
        { offset: fadeEnd, opacity: 0 },
        { offset: 1, opacity: 0 },
      ],
      { duration, fill: 'forwards' }
    );

    const underMove = underEl.animate(motionKeyframes, { duration, fill: 'forwards' });
    const underOpacity = underEl.animate(
      [
        { offset: 0, opacity: 0 },
        { offset: underReveal, opacity: 0 },
        { offset: fadeStart, opacity: 0.94 },
        { offset: fadeEnd, opacity: 0.92, easing: 'ease-out' },
        { offset: 1, opacity: backCfg.opacity },
      ],
      { duration, fill: 'forwards' }
    );

    animations.push(topMove, topOpacity, underMove, underOpacity);
    underMove.onfinish = () => {
      if (cancelled) return;
      onTuckLandedRef.current();
      finish();
    };

    return () => {
      cancelled = true;
      animations.forEach((a) => a.cancel());
    };
  }, [item]);

  const tone = RATING_TONE[item.rating];

  return (
    <>
      {item.outcome === 'tuck' && !item.soloCard && (
        <Flashcard
          ref={underCardRef}
          word={item.word}
          completedCount={item.completedCount}
          totalCount={item.totalCount}
          revealed={false}
          studyMode={studyMode}
          accent={accent}
          shortcuts={shortcuts}
          interactive={false}
          useGlass={false}
          dimBody={true}
          style={{ opacity: 0, zIndex: 2, transformOrigin: 'center bottom' }}
          className="!absolute inset-0 !shadow-none"
        />
      )}
      <Flashcard
        ref={topCardRef}
        word={item.word}
        completedCount={item.completedCount}
        totalCount={item.totalCount}
        revealed={item.wasRevealed ?? true}
        studyMode={studyMode}
        accent={accent}
        shortcuts={shortcuts}
        interactive={false}
        useGlass={false}
        borderTone={tone}
        borderEmphasis="active"
        borderIntensity={1}
        style={{ zIndex: 40, transformOrigin: 'center bottom' }}
        className="!absolute inset-0"
      />
    </>
  );
}

interface DragPhaseState {
  active: boolean;
  dir: -1 | 0 | 1;
  showPill: boolean;
  ready: boolean;
  committingKey: string | null;
  parkedDx: number;
  parkedDy: number;
  parkedRot: number;
}

const IDLE_DRAG: DragPhaseState = {
  active: false,
  dir: 0,
  showPill: false,
  ready: false,
  committingKey: null,
  parkedDx: 0,
  parkedDy: 0,
  parkedRot: 0,
};

export function FlashcardDeck({
  upcomingDeck,
  completedCount,
  totalCount,
  revealed,
  studyMode = 'recall',
  spellingSummary = null,
  spellInputBridge,
  accent,
  shortcuts,
  hoveredRating,
  hoveredMaster = false,
  showSwipeHint = false,
  onDismissSwipeHint,
  lastExitTransition,
  lastUndoEventId = 0,
  onExitTransitionComplete,
  onUndoAnimationComplete,
  onReveal,
  onSpellingComplete,
  onSpellingAutoAdvance,
  onSpellingSkip,
  onRate,
  onMaster,
  onHoverMaster,
  onDragPillVisibleChange,
  onSpeak,
  onToggleAccent,
  onSelectMnemonicIndex,
  onAppendMnemonic,
  onAppendMnemonics,
  onEditMnemonicAt,
  aiConfig,
  onUpdateAiStyles,
  onOpenAiSettings,
  onLookupWord,
}: FlashcardDeckProps) {
  const glass = useLiquidGlassEnabled();
  const deckSlotRef = useRef<HTMLDivElement | null>(null);
  const frontCardRef = useRef<HTMLDivElement | null>(null);
  const bgLayerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const dragPillRef = useRef<HTMLDivElement | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const lastSeenUndoIdRef = useRef(0);
  const onUndoAnimationCompleteRef = useRef(onUndoAnimationComplete);
  onUndoAnimationCompleteRef.current = onUndoAnimationComplete;
  const [outgoingList, setOutgoingList] = useState<CardExitTransition[]>([]);
  const outgoingListRef = useRef<CardExitTransition[]>([]);
  // Ignore any exit transition that already existed before this deck mounted (e.g. after switching tabs)
  const lastSeenTransitionIdRef = useRef<string | null>(lastExitTransition?.id ?? null);
  const [drag, setDrag] = useState<DragPhaseState>(IDLE_DRAG);
  const dragPhaseRef = useRef<DragPhaseState>(IDLE_DRAG);
  dragPhaseRef.current = drag;
  const lastDragPillRef = useRef<{
    text: string;
    tone: 'left' | 'right';
    ready: boolean;
  }>({
    text: '记得',
    tone: 'right',
    ready: false,
  });

  const frontWord = upcomingDeck[0] ?? null;
  const frontCardKey = frontWord ? `${frontWord.id}-${frontWord.reviewCount}` : null;

  // One-time interruptible 120fps rAF peek glide + floating gesture hint state
  const hasPlayedPeekRef = useRef(false);
  const peekStartTimerRef = useRef<number | null>(null);
  const peekRafRef = useRef<number | null>(null);
  const peekActiveRef = useRef(false);
  const peekToneRef = useRef<CardTone | null>(null);
  const peekPoseRef = useRef({ dx: 0, dy: 0, rot: 0, liftT: 0 });
  const [peekTone, setPeekTone] = useState<CardTone | null>(null);
  const [peekDirection, setPeekDirection] = useState<SwipeHintDirection>(null);
  const [hintRevealReady, setHintRevealReady] = useState(false);

  // Pointer gesture tracking (kept in ref for zero stale closures)
  const gestureRef = useRef<{
    pointerId: number | null;
    startX: number;
    startY: number;
    lastX: number;
    lastTime: number;
    velocityX: number;
    dx: number;
    dy: number;
    rot: number;
    progress: number;
    axisLock: 'none' | 'x' | 'y';
    moved: boolean;
    captured: boolean;
    cardKey: string | null;
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    velocityX: 0,
    dx: 0,
    dy: 0,
    rot: 0,
    progress: 0,
    axisLock: 'none',
    moved: false,
    captured: false,
    cardKey: null,
  });

  const cancelPendingDragFrame = useCallback(() => {
    if (dragRafRef.current !== null) {
      window.cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
  }, []);

  const applyLiveDragDom = useCallback((isRevealed: boolean) => {
    const g = gestureRef.current;
    const frontEl = frontCardRef.current;
    if (frontEl) {
      frontEl.style.transition = 'none';
      frontEl.style.transform = `translate3d(${g.dx.toFixed(2)}px, ${g.dy.toFixed(2)}px, 0) rotate(${g.rot.toFixed(2)}deg)`;
      const glow = isRevealed && Math.abs(g.dx) > 10 ? Math.min(1, 0.24 + g.progress * 0.76) : 0;
      frontEl.style.setProperty('--card-glow-opacity', glow.toFixed(3));
    }

    const liftT = isRevealed ? g.progress * 0.65 : 0;
    for (let layerIdx = 1; layerIdx < LAYER_STYLE.length; layerIdx++) {
      const bgEl = bgLayerRefs.current[layerIdx];
      if (!bgEl) continue;
      const cur = LAYER_STYLE[layerIdx];
      const prev = LAYER_STYLE[layerIdx - 1];
      const y = cur.y + (prev.y - cur.y) * liftT;
      const scale = cur.scale + (prev.scale - cur.scale) * liftT;
      const opacity = cur.opacity + (prev.opacity - cur.opacity) * liftT;
      bgEl.style.transition = 'none';
      bgEl.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
      bgEl.style.opacity = opacity.toFixed(3);
    }

    const pillEl = dragPillRef.current;
    if (pillEl) {
      const showPill = isRevealed && Math.abs(g.dx) > 10 && g.progress > 0.08;
      const ready = g.progress >= 1;
      const offsetX = showPill ? Math.max(-22, Math.min(22, g.dx * 0.14)) : 0;
      pillEl.style.opacity = showPill ? Math.min(1, g.progress * 1.25).toFixed(3) : '0';
      pillEl.style.transform = `translate3d(calc(-50% + ${offsetX.toFixed(1)}px), ${
        showPill ? 0 : 6
      }px, 0) scale(${showPill ? (ready ? 1.04 : 0.96 + g.progress * 0.04) : 0.92})`;
    }
  }, []);

  const resetLiveDragDom = useCallback(() => {
    cancelPendingDragFrame();
    const frontEl = frontCardRef.current;
    if (frontEl) {
      frontEl.style.transition =
        'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, border-color 150ms ease, box-shadow 150ms ease';
      frontEl.style.transform = 'translate3d(0, 0, 0) scale(1)';
      frontEl.style.removeProperty('--card-glow-opacity');
    }
    for (let layerIdx = 1; layerIdx < LAYER_STYLE.length; layerIdx++) {
      const bgEl = bgLayerRefs.current[layerIdx];
      if (!bgEl) continue;
      const cur = LAYER_STYLE[layerIdx];
      bgEl.style.transition =
        'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease';
      bgEl.style.transform = `translate3d(0, ${cur.y}px, 0) scale(${cur.scale})`;
      bgEl.style.opacity = String(cur.opacity);
    }
    const pillEl = dragPillRef.current;
    if (pillEl) {
      pillEl.style.opacity = '0';
      pillEl.style.transform = 'translate3d(-50%, 6px, 0) scale(0.92)';
    }
  }, [cancelPendingDragFrame]);

  useEffect(() => cancelPendingDragFrame, [cancelPendingDragFrame]);

  const cancelPeekNudge = useCallback(
    (smoothReset = true) => {
      if (peekStartTimerRef.current !== null) {
        window.clearTimeout(peekStartTimerRef.current);
        peekStartTimerRef.current = null;
      }
      if (peekRafRef.current !== null) {
        window.cancelAnimationFrame(peekRafRef.current);
        peekRafRef.current = null;
      }
      const wasActive = peekActiveRef.current;
      peekActiveRef.current = false;
      peekPoseRef.current = { dx: 0, dy: 0, rot: 0, liftT: 0 };
      if (peekToneRef.current !== null) {
        peekToneRef.current = null;
        setPeekTone(null);
      }
      setPeekDirection(null);
      if (wasActive && smoothReset) {
        resetLiveDragDom();
      }
    },
    [resetLiveDragDom]
  );

  useEffect(() => () => cancelPeekNudge(false), [cancelPeekNudge]);

  // Queue outgoing animation whenever a new exit transition arrives
  useEffect(() => {
    if (!lastExitTransition) {
      outgoingListRef.current = [];
      setOutgoingList([]);
      lastSeenTransitionIdRef.current = null;
      return;
    }
    if (lastExitTransition.id === lastSeenTransitionIdRef.current) return;
    lastSeenTransitionIdRef.current = lastExitTransition.id;
    const next = [...outgoingListRef.current.slice(-2), lastExitTransition];
    outgoingListRef.current = next;
    setOutgoingList(next);
  }, [lastExitTransition]);

  // Clear parked drag state the instant the front card advances
  useEffect(() => {
    setDrag((prev) =>
      prev.committingKey && prev.committingKey !== frontCardKey ? IDLE_DRAG : prev
    );
  }, [frontCardKey]);

  // Play a crisp return-to-deck micro-animation when a card is brought back via Undo
  useLayoutEffect(() => {
    if (!lastUndoEventId || lastUndoEventId === lastSeenUndoIdRef.current) return;
    lastSeenUndoIdRef.current = lastUndoEventId;
    const el = frontCardRef.current;
    if (!el || prefersReducedMotion()) {
      onUndoAnimationCompleteRef.current?.(lastUndoEventId);
      return;
    }

    let cancelled = false;
    const anim = el.animate(
      [
        { transform: 'translate3d(42px, -12px, 0) rotate(2.5deg) scale(0.965)', opacity: 0.35 },
        { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', opacity: 1 },
      ],
      {
        duration: 230,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }
    );
    anim.onfinish = () => {
      if (!cancelled) {
        onUndoAnimationCompleteRef.current?.(lastUndoEventId);
      }
    };
    return () => {
      cancelled = true;
      anim.cancel();
    };
  }, [lastUndoEventId, frontCardKey]);

  const handleOutgoingComplete = useCallback(
    (id: string) => {
      const next = outgoingListRef.current.filter((item) => item.id !== id);
      outgoingListRef.current = next;
      setOutgoingList(next);
      if (next.length === 0) {
        onExitTransitionComplete?.(lastSeenTransitionIdRef.current ?? id);
      }
    },
    [onExitTransitionComplete]
  );

  const handleTuckLanded = useCallback(() => {
    const slot = deckSlotRef.current;
    if (!slot || prefersReducedMotion()) return;
    slot.animate(
      [
        { transform: 'translateY(0)' },
        { transform: 'translateY(2.5px)' },
        { transform: 'translateY(0)' },
      ],
      { duration: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }, []);

  // Suppress synthetic click on drag-passthrough children (e.g. MnemonicBox) right after a horizontal swipe
  const suppressClickRef = useRef(false);
  const suppressClickTimerRef = useRef<number | null>(null);

  const armClickSuppression = useCallback(() => {
    suppressClickRef.current = true;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
    }
    suppressClickTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false;
      suppressClickTimerRef.current = null;
    }, 320);
  }, []);

  useEffect(() => {
    return () => {
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current);
      }
    };
  }, []);

  const handleFrontClickCapture = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as Node | null;
    if (!target || !e.currentTarget.contains(target)) return;
    if (!suppressClickRef.current) return;
    suppressClickRef.current = false;
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!frontWord || !frontCardKey) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!e.isPrimary) return;

      // Never hijack pointer events bubbling from React Portals (e.g. ConfirmDialog, MnemonicPickerModal, Popover)
      // or clicks on inner interactive controls (accent/speak buttons, inputs),
      // while allowing swipes that start on drag-passthrough surfaces such as MnemonicBox.
      const target = e.target as HTMLElement | null;
      if (!target || !e.currentTarget.contains(target)) {
        return;
      }
      if (
        target.closest(
          'button:not([data-drag-passthrough="true"]), a, input, textarea, [data-no-drag="true"]'
        )
      ) {
        return;
      }

      if (peekActiveRef.current || peekStartTimerRef.current !== null) {
        cancelPeekNudge(true);
      }

      gestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastTime: performance.now(),
        velocityX: 0,
        dx: 0,
        dy: 0,
        rot: 0,
        progress: 0,
        axisLock: 'none',
        moved: false,
        captured: false,
        cardKey: frontCardKey,
      };
    },
    [frontWord, frontCardKey, cancelPeekNudge]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const g = gestureRef.current;
      if (g.pointerId !== e.pointerId) return;

      const rawDx = e.clientX - g.startX;
      const rawDy = e.clientY - g.startY;

      if (g.axisLock === 'none') {
        const dist = Math.hypot(rawDx, rawDy);
        if (dist < 7) return;
        // Ignore clearly vertical gestures while tolerating natural diagonal mobile thumb swipes
        if (Math.abs(rawDy) > Math.abs(rawDx) * 1.45) {
          g.axisLock = 'y';
          return;
        }
        g.axisLock = 'x';
        g.moved = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
          g.captured = true;
        } catch {
          // ignore capture failure
        }
      }

      if (g.axisLock !== 'x') return;

      const now = performance.now();
      const dt = Math.max(1, now - g.lastTime);
      const instantVel = (e.clientX - g.lastX) / dt;
      g.velocityX = g.velocityX * 0.55 + instantVel * 0.45;
      g.lastX = e.clientX;
      g.lastTime = now;

      if (!revealed) {
        // Gentle rubber-band resistance before reveal (direct GPU rAF, zero React re-render per move)
        const dampX = Math.tanh(rawDx / 90) * 18;
        const dampY = Math.tanh(rawDy / 90) * 7;
        const dampRot = dampX * 0.06;
        g.dx = dampX;
        g.dy = dampY;
        g.rot = dampRot;
        g.progress = 0;
        if (dragRafRef.current === null) {
          dragRafRef.current = window.requestAnimationFrame(() => {
            dragRafRef.current = null;
            applyLiveDragDom(false);
          });
        }
        if (!dragPhaseRef.current.active) {
          setDrag({
            active: true,
            dir: 0,
            showPill: false,
            ready: false,
            committingKey: null,
            parkedDx: 0,
            parkedDy: 0,
            parkedRot: 0,
          });
        }
        return;
      }

      const dx = Math.max(-210, Math.min(210, rawDx));
      const dy = Math.max(-52, Math.min(46, rawDy * 0.25));
      const rot = dx * 0.045;
      const progress = Math.min(1, Math.abs(dx) / DRAG_COMMIT_DISTANCE);

      g.dx = dx;
      g.dy = dy;
      g.rot = rot;
      g.progress = progress;

      if (dragRafRef.current === null) {
        dragRafRef.current = window.requestAnimationFrame(() => {
          dragRafRef.current = null;
          applyLiveDragDom(true);
        });
      }

      const nextDir: -1 | 0 | 1 = dx < -10 ? -1 : dx > 10 ? 1 : 0;
      const nextShowPill = nextDir !== 0 && progress > 0.08;
      const nextReady = progress >= 1;
      const prev = dragPhaseRef.current;

      if (nextReady && !prev.ready) {
        triggerHapticSelection();
      }

      if (
        !prev.active ||
        prev.dir !== nextDir ||
        prev.showPill !== nextShowPill ||
        prev.ready !== nextReady
      ) {
        setDrag({
          active: true,
          dir: nextDir,
          showPill: nextShowPill,
          ready: nextReady,
          committingKey: null,
          parkedDx: 0,
          parkedDy: 0,
          parkedRot: 0,
        });
      }
    },
    [revealed, applyLiveDragDom]
  );

  const finishPointer = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
      const g = gestureRef.current;
      if (g.pointerId !== e.pointerId) return;

      if (g.captured) {
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }

      const wasHorizontal = g.axisLock === 'x';
      const wasVertical = g.axisLock === 'y';
      const wasTap = !cancelled && g.axisLock === 'none' && !g.moved;
      const wasMoved = g.moved;
      const finalDx = g.dx;
      const finalDy = g.dy;
      const finalRot = g.rot;
      const finalVelX = g.velocityX;
      const keyAtStart = g.cardKey;

      g.pointerId = null;
      g.axisLock = 'none';
      g.captured = false;
      g.moved = false;

      if (wasMoved || wasVertical) {
        armClickSuppression();
      }

      if (wasTap) {
        if (!revealed && studyMode !== 'spell') {
          onReveal();
        }
        return;
      }

      if (!wasHorizontal || cancelled) {
        resetLiveDragDom();
        setDrag(IDLE_DRAG);
        return;
      }

      if (!revealed) {
        resetLiveDragDom();
        setDrag(IDLE_DRAG);
        return;
      }

      const passedDistance = Math.abs(finalDx) >= DRAG_COMMIT_DISTANCE;
      const passedFlick =
        Math.abs(finalDx) >= DRAG_FLICK_DISTANCE &&
        Math.abs(finalVelX) >= DRAG_FLICK_VELOCITY &&
        Math.sign(finalDx) === Math.sign(finalVelX);

      if (passedDistance || passedFlick) {
        cancelPendingDragFrame();
        const rating: ReviewRating = finalDx < 0 ? 1 : 3;
        // Park at release coordinates during the brief IndexedDB commit so handoff is seamless
        setDrag({
          active: false,
          dir: finalDx < 0 ? -1 : 1,
          showPill: false,
          ready: true,
          committingKey: keyAtStart,
          parkedDx: finalDx,
          parkedDy: finalDy,
          parkedRot: finalRot,
        });
        void onRate(rating, {
          fromX: finalDx,
          fromY: finalDy,
          fromRot: finalRot,
          velocityX: finalVelX,
        }).finally(() => {
          setDrag((prev) =>
            prev.committingKey === keyAtStart ? IDLE_DRAG : prev
          );
        });
      } else {
        resetLiveDragDom();
        setDrag(IDLE_DRAG);
      }
    },
    [revealed, studyMode, onReveal, onRate, armClickSuppression, resetLiveDragDom, cancelPendingDragFrame]
  );

  // Derive active front card visual feedback (drag takes priority over button hover)
  const isFrontDragged =
    drag.active || Boolean(drag.committingKey && drag.committingKey === frontCardKey);
  const dragDir = drag.dir;

  let frontTransform = 'translate3d(0, 0, 0) scale(1)';
  let frontBorderTone: CardTone | null = null;
  let frontBorderEmphasis: CardBorderEmphasis = 'active';
  let frontBorderIntensity = 0;

  if (frontWord) {
    if (isFrontDragged) {
      const tx = drag.active ? gestureRef.current.dx : drag.parkedDx;
      const ty = drag.active ? gestureRef.current.dy : drag.parkedDy;
      const trot = drag.active ? gestureRef.current.rot : drag.parkedRot;
      frontTransform = `translate3d(${tx}px, ${ty}px, 0) rotate(${trot}deg)`;
      if (revealed && dragDir !== 0) {
        const dragRating: ReviewRating = dragDir < 0 ? 1 : 3;
        frontBorderTone = RATING_TONE[dragRating];
        frontBorderEmphasis = 'active';
        frontBorderIntensity = drag.active
          ? Math.min(1, 0.24 + gestureRef.current.progress * 0.76)
          : 1;
      }
    } else if (hoveredMaster) {
      frontBorderTone = 'success';
      frontBorderEmphasis = 'hover';
      frontBorderIntensity = 0.65;
    } else if (revealed && hoveredRating !== null) {
      frontBorderTone = RATING_TONE[hoveredRating];
      frontBorderEmphasis = 'hover';
      frontBorderIntensity = 0.65;
    } else if (revealed && peekTone) {
      if (peekActiveRef.current) {
        const p = peekPoseRef.current;
        frontTransform = `translate3d(${p.dx.toFixed(2)}px, ${p.dy.toFixed(2)}px, 0) rotate(${p.rot.toFixed(2)}deg)`;
      }
      frontBorderTone = peekTone;
      frontBorderEmphasis = 'hover';
      frontBorderIntensity = 0;
    }
  }

  const canShowSwipeHint = Boolean(
    showSwipeHint &&
      onDismissSwipeHint &&
      revealed &&
      frontWord &&
      !drag.active &&
      !drag.committingKey &&
      outgoingList.length === 0
  );

  useEffect(() => {
    if (!canShowSwipeHint) {
      setHintRevealReady(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setHintRevealReady(true);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [canShowSwipeHint]);

  const showSwipeHintUi = canShowSwipeHint && hintRevealReady;

  // 仅在首次翻开并落定后，通过 120fps rAF 连续平滑曲线驱动一次柔缓右/左探动：
  // 卡片位移、旋转、背景叠牌视差与边缘光晕同帧联动，起止速度为 0，且在任意帧均可无缝打断。
  useEffect(() => {
    if (
      !showSwipeHintUi ||
      hasPlayedPeekRef.current ||
      hoveredRating !== null ||
      hoveredMaster ||
      prefersReducedMotion()
    ) {
      return;
    }

    const RIGHT_MS = 760;
    const PAUSE_MS = 180;
    const LEFT_START = RIGHT_MS + PAUSE_MS;
    const LEFT_MS = 760;
    const TOTAL_MS = LEFT_START + LEFT_MS;
    const MAX_DX = 26;
    const MAX_DY = -2.5;
    const MAX_ROT = 1.35;
    const MAX_GLOW = 0.56;
    const MAX_LIFT = 0.16;

    const applyPeekFrame = (
      dx: number,
      dy: number,
      rot: number,
      glow: number,
      liftT: number
    ) => {
      peekPoseRef.current = { dx, dy, rot, liftT };
      const frontEl = frontCardRef.current;
      if (frontEl) {
        frontEl.style.transition = 'none';
        frontEl.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg)`;
        frontEl.style.setProperty('--card-glow-opacity', glow.toFixed(3));
      }
      for (let layerIdx = 1; layerIdx < LAYER_STYLE.length; layerIdx++) {
        const bgEl = bgLayerRefs.current[layerIdx];
        if (!bgEl) continue;
        const cur = LAYER_STYLE[layerIdx];
        const prev = LAYER_STYLE[layerIdx - 1];
        const y = cur.y + (prev.y - cur.y) * liftT;
        const scale = cur.scale + (prev.scale - cur.scale) * liftT;
        const opacity = cur.opacity + (prev.opacity - cur.opacity) * liftT;
        bgEl.style.transition = 'none';
        bgEl.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
        bgEl.style.opacity = opacity.toFixed(3);
      }
    };

    peekStartTimerRef.current = window.setTimeout(() => {
      peekStartTimerRef.current = null;
      if (
        hasPlayedPeekRef.current ||
        gestureRef.current.pointerId !== null ||
        dragPhaseRef.current.active ||
        !frontCardRef.current
      ) {
        return;
      }

      hasPlayedPeekRef.current = true;
      peekActiveRef.current = true;
      const startTime = performance.now();

      const step = (now: number) => {
        if (!peekActiveRef.current) return;
        const elapsed = now - startTime;

        if (elapsed >= TOTAL_MS) {
          peekRafRef.current = null;
          peekActiveRef.current = false;
          peekPoseRef.current = { dx: 0, dy: 0, rot: 0, liftT: 0 };
          if (peekToneRef.current !== null) {
            peekToneRef.current = null;
            setPeekTone(null);
          }
          setPeekDirection(null);
          resetLiveDragDom();
          return;
        }

        if (elapsed < RIGHT_MS) {
          const amp = smoothPeekBell(elapsed / RIGHT_MS);
          if (peekToneRef.current !== 'info') {
            peekToneRef.current = 'info';
            setPeekTone('info');
            setPeekDirection('right');
          }
          applyPeekFrame(
            MAX_DX * amp,
            MAX_DY * amp,
            MAX_ROT * amp,
            MAX_GLOW * amp,
            MAX_LIFT * amp
          );
        } else if (elapsed < LEFT_START) {
          if (peekToneRef.current !== null) {
            peekToneRef.current = null;
            setPeekTone(null);
            setPeekDirection(null);
          }
          applyPeekFrame(0, 0, 0, 0, 0);
        } else {
          const amp = smoothPeekBell((elapsed - LEFT_START) / LEFT_MS);
          if (peekToneRef.current !== 'error') {
            peekToneRef.current = 'error';
            setPeekTone('error');
            setPeekDirection('left');
          }
          applyPeekFrame(
            -MAX_DX * amp,
            MAX_DY * amp,
            -MAX_ROT * amp,
            MAX_GLOW * amp,
            MAX_LIFT * amp
          );
        }

        peekRafRef.current = window.requestAnimationFrame(step);
      };

      peekRafRef.current = window.requestAnimationFrame(step);
    }, 240);

    return () => {
      cancelPeekNudge(true);
    };
  }, [showSwipeHintUi, hoveredRating, hoveredMaster, frontCardKey, cancelPeekNudge, resetLiveDragDom]);

  // Live top status pill (only visible while actively dragging a revealed card; never overlaps card text)
  const showDragPill = drag.active && revealed && drag.showPill;
  const dragReady = drag.ready;

  useEffect(() => {
    onDragPillVisibleChange?.(showDragPill);
  }, [showDragPill, onDragPillVisibleChange]);

  useEffect(() => {
    return () => {
      onDragPillVisibleChange?.(false);
    };
  }, [onDragPillVisibleChange]);

  if (showDragPill) {
    lastDragPillRef.current = {
      text: dragDir < 0 ? '重学' : '记得',
      tone: dragDir < 0 ? 'left' : 'right',
      ready: dragReady,
    };
  }

  const pillDisplay = lastDragPillRef.current;
  const dragPillToneClass = glass
    ? pillDisplay.tone === 'left'
      ? pillDisplay.ready
        ? 'border-rose-400/70 bg-rose-500/92 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_8px_22px_rgba(244,63,94,0.32)]'
        : 'border-rose-500/35 bg-white/76 text-rose-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_8px_20px_rgba(0,0,0,0.08)] dark:border-rose-400/40 dark:bg-[#282828]/80 dark:text-rose-300 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_10px_24px_rgba(0,0,0,0.28)]'
      : pillDisplay.ready
      ? 'border-blue-400/70 bg-blue-600/92 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_8px_22px_rgba(37,99,235,0.32)]'
      : 'border-blue-500/35 bg-white/76 text-blue-600 shadow-[inset_0_1px_0_rgba(255,255,255,0.5),0_8px_20px_rgba(0,0,0,0.08)] dark:border-blue-400/40 dark:bg-[#282828]/80 dark:text-blue-300 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_10px_24px_rgba(0,0,0,0.28)]'
    : pillDisplay.tone === 'left'
    ? pillDisplay.ready
      ? 'border-rose-500 bg-rose-500 text-white shadow-md shadow-rose-500/20 dark:border-rose-400 dark:bg-rose-500 dark:text-white'
      : 'border-rose-500/35 bg-rose-50/92 text-rose-600 shadow-xs dark:border-rose-400/35 dark:bg-rose-950/88 dark:text-rose-300'
    : pillDisplay.ready
    ? 'border-blue-500 bg-blue-600 text-white shadow-md shadow-blue-500/20 dark:border-blue-400 dark:bg-blue-500 dark:text-white'
    : 'border-blue-500/35 bg-blue-50/92 text-blue-600 shadow-xs dark:border-blue-400/35 dark:bg-blue-950/88 dark:text-blue-300';
  const dragPillOffsetX = showDragPill
    ? Math.max(-22, Math.min(22, gestureRef.current.dx * 0.14))
    : 0;

  // Render back-to-front so DOM stacking matches z-index cleanly
  const visibleDeck = upcomingDeck.slice(0, LAYER_STYLE.length);

  return (
    <div className="relative w-full pb-7 md:pb-10">
      {/* Live Drag Status Pill (GPU-composited frosted pill, zero WebGL rebuild during drag) */}
      <div
        ref={dragPillRef}
        aria-hidden="true"
        data-glass-skip=""
        style={{
          opacity: showDragPill ? Math.min(1, gestureRef.current.progress * 1.25) : 0,
          transform: `translate3d(calc(-50% + ${dragPillOffsetX.toFixed(1)}px), ${
            showDragPill ? 0 : 6
          }px, 0) scale(${showDragPill ? (dragReady ? 1.04 : 0.96 + gestureRef.current.progress * 0.04) : 0.92})`,
        }}
        className={`pointer-events-none absolute -top-[52px] md:-top-12 left-1/2 z-50 inline-flex h-8 items-center whitespace-nowrap rounded-full border px-4 text-[12.5px] font-semibold tracking-wide backdrop-blur-md transition-[background-color,border-color,color,box-shadow] duration-100 will-change-transform ${dragPillToneClass}`}
      >
        <span className="text-trim">{pillDisplay.text}</span>
      </div>

      {/* Stacked Card Deck Slot */}
      <div
        ref={deckSlotRef}
        className={`relative ${FLASHCARD_HEIGHT_CLASS} w-full`}
      >
        {/* Live Deck Layers (Back -> Front, keyed stably so cards smoothly glide forward) */}
        {[...visibleDeck].reverse().map((word, reverseIdx) => {
          const layerIdx = visibleDeck.length - 1 - reverseIdx;
          const isFront = layerIdx === 0;
          const cardKey = `${word.id}-${word.reviewCount}`;

          if (isFront) {
            return (
              <Flashcard
                ref={frontCardRef}
                key={cardKey}
                word={word}
                completedCount={completedCount}
                totalCount={totalCount}
                revealed={revealed}
                studyMode={studyMode}
                spellingSummary={spellingSummary}
                spellInputBridge={spellInputBridge}
                accent={accent}
                shortcuts={shortcuts}
                interactive={true}
                dragging={drag.active}
                liveGlow={Boolean(peekTone) && !drag.active}
                borderTone={frontBorderTone}
                borderEmphasis={frontBorderEmphasis}
                borderIntensity={frontBorderIntensity}
                onClickCapture={handleFrontClickCapture}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={(e) => finishPointer(e, false)}
                onPointerCancel={(e) => finishPointer(e, true)}
                onReveal={onReveal}
                onSpellingComplete={onSpellingComplete}
                onSpellingAutoAdvance={onSpellingAutoAdvance}
                onSpellingSkip={onSpellingSkip}
                onMaster={onMaster}
                onHoverMaster={onHoverMaster}
                onSpeak={onSpeak}
                onToggleAccent={onToggleAccent}
                onSelectMnemonicIndex={onSelectMnemonicIndex}
                onAppendMnemonic={onAppendMnemonic}
                onAppendMnemonics={onAppendMnemonics}
                onEditMnemonicAt={onEditMnemonicAt}
                aiConfig={aiConfig}
                onUpdateAiStyles={onUpdateAiStyles}
                onOpenAiSettings={onOpenAiSettings}
                onLookupWord={onLookupWord}
                style={{
                  zIndex: LAYER_STYLE[0].z,
                  transform: frontTransform,
                  touchAction: 'pan-y',
                  transition:
                    isFrontDragged || peekActiveRef.current
                      ? 'none'
                      : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, border-color 150ms ease, box-shadow 150ms ease',
                }}
                className={`!absolute inset-0 ${
                  drag.active ? '!cursor-grabbing' : ''
                }`}
              />
            );
          }

          // Background deck layers: smoothly lift forward with parallax while top card is dragged or peeking
          const cur = LAYER_STYLE[layerIdx];
          const prev = LAYER_STYLE[layerIdx - 1];
          const liftT =
            drag.active && revealed
              ? gestureRef.current.progress * 0.65
              : peekActiveRef.current && revealed
              ? peekPoseRef.current.liftT
              : 0;
          const y = cur.y + (prev.y - cur.y) * liftT;
          const scale = cur.scale + (prev.scale - cur.scale) * liftT;
          const opacity = cur.opacity + (prev.opacity - cur.opacity) * liftT;

          return (
            <Flashcard
              ref={(el) => {
                bgLayerRefs.current[layerIdx] = el;
              }}
              key={cardKey}
              word={word}
              completedCount={completedCount + layerIdx}
              totalCount={totalCount}
              revealed={false}
              studyMode={studyMode}
              accent={accent}
              shortcuts={shortcuts}
              interactive={false}
              useGlass={false}
              skipGlassBackdrop={true}
              dimBody={true}
              hideContent={layerIdx >= 2}
              style={{
                zIndex: cur.z,
                transformOrigin: 'center bottom',
                transform: `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`,
                opacity: Number(opacity.toFixed(3)),
                transition:
                  (drag.active || peekActiveRef.current) && revealed
                    ? 'none'
                    : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease',
              }}
              className="!absolute inset-0"
            />
          );
        })}

        {/* Outgoing Animated Cards (Tuck behind stack / Toss off screen) */}
        {outgoingList.map((item) => (
          <OutgoingCardLayer
            key={item.id}
            item={item}
            studyMode={studyMode}
            accent={accent}
            shortcuts={shortcuts}
            onTuckLanded={handleTuckLanded}
            onComplete={handleOutgoingComplete}
          />
        ))}
      </div>

      <AnimatePresence>
        {showSwipeHintUi && onDismissSwipeHint && (
          <SwipeGestureHint
            shortcuts={shortcuts}
            activeDirection={peekDirection}
            onDismiss={onDismissSwipeHint}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
