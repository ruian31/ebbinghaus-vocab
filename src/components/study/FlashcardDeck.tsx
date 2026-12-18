import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GlassLayer } from '@/components/liquid-glass';
import { useLiquidGlassEnabled } from '../../lib/liquidGlassMode';
import type { AccentType, ReviewRating, ShortcutMap, WordItem } from '../../types/vocab';
import { willRatingRequeue } from '../../lib/ebbinghaus';
import type { CardDragContext, CardExitTransition } from '../../hooks/useStudySession';
import { Flashcard, type CardBorderEmphasis, type CardTone } from './Flashcard';

interface FlashcardDeckProps {
  upcomingDeck: WordItem[];
  completedCount: number;
  totalCount: number;
  revealed: boolean;
  accent: AccentType;
  shortcuts: ShortcutMap;
  hoveredRating: ReviewRating | null;
  lastExitTransition: CardExitTransition | null;
  lastUndoEventId?: number;
  onExitTransitionComplete?: (id: string) => void;
  onUndoAnimationComplete?: (eventId: number) => void;
  onReveal: () => void;
  onRate: (rating: ReviewRating, dragContext?: CardDragContext) => Promise<void>;
  onSpeak: () => void;
  onToggleAccent: () => void;
  onSelectMnemonicIndex: (wordId: string, nextIndex: number) => Promise<void>;
  onAppendMnemonic: (wordId: string, text: string) => Promise<void>;
  onEditMnemonicAt: (wordId: string, index: number, text: string) => Promise<void>;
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

interface OutgoingCardLayerProps {
  item: CardExitTransition;
  accent: AccentType;
  shortcuts: ShortcutMap;
  onTuckLanded: () => void;
  onComplete: (id: string) => void;
}

function OutgoingCardLayer({
  item,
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

    // === TOSS OFF SCREEN ===
    if (item.outcome === 'toss') {
      topEl.style.zIndex = '40';
      const sx = drag ? drag.fromX : 0;
      const sy = drag ? drag.fromY : 0;
      const srot = drag ? drag.fromRot : 0;
      const speedBoost = drag ? Math.min(90, Math.abs(drag.velocityX) * 80) : 0;
      const duration = drag ? Math.max(180, 255 - speedBoost) : 295;
      const endX = Math.max(460, sx + 340);

      const anim = topEl.animate(
        [
          {
            transform: `translate3d(${sx}px, ${sy}px, 0) rotate(${srot}deg) scale(1)`,
            opacity: 1,
          },
          {
            transform: `translate3d(${endX}px, ${sy - 62}px, 0) rotate(${srot + 15}deg) scale(0.95)`,
            opacity: 0,
          },
        ],
        {
          duration,
          easing: drag ? 'cubic-bezier(0.22, 0.61, 0.36, 1)' : 'cubic-bezier(0.32, 0, 0.25, 1)',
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

    // === TUCK BACK BEHIND THE DECK (Continuous Elliptical Arc + Dual-Layer Optical Crossfade) ===
    const underEl = underCardRef.current;
    const cardWidth = topEl.offsetWidth || 420;
    const backIdx = Math.min(
      Math.max(1, item.nextDeckLength - 1),
      LAYER_STYLE.length - 1
    );
    const backCfg = LAYER_STYLE[backIdx];

    const isNarrowViewport =
      typeof window !== 'undefined' && window.innerWidth < 640;

    let startX = 0;
    let startY = 0;
    let startRot = 0;
    let apexX: number;
    let apexY: number;
    let apexRot: number;
    let midX: number;
    let midY: number;
    let midRot: number;
    let duration: number;
    let apexOffset: number;
    let midOffset: number;

    if (drag) {
      const dir = drag.fromX <= 0 ? -1 : 1;
      const minApex = Math.min(230, Math.max(145, cardWidth * 0.42));
      const velBoost = Math.min(50, Math.abs(drag.velocityX) * 42);
      startX = drag.fromX;
      startY = drag.fromY;
      startRot = drag.fromRot;
      apexX = dir * Math.min(270, Math.max(minApex, Math.abs(drag.fromX) + 32 + velBoost));
      apexY = drag.fromY + 22;
      apexRot = dir * 7.5;
      midX = apexX * 0.44;
      midY = backCfg.y + 18;
      midRot = dir * 2.2;
      duration = 345;
      apexOffset = 0.32;
      midOffset = 0.68;
    } else if (isNarrowViewport) {
      apexX = -28;
      apexY = -58;
      apexRot = -4;
      midX = -14;
      midY = backCfg.y - 8;
      midRot = -1.2;
      duration = 365;
      apexOffset = 0.38;
      midOffset = 0.72;
    } else {
      const dist = Math.min(235, Math.max(155, cardWidth * 0.42));
      apexX = -dist;
      apexY = 20;
      apexRot = -7.5;
      midX = -dist * 0.44;
      midY = backCfg.y + 18;
      midRot = -2.2;
      duration = 370;
      apexOffset = 0.38;
      midOffset = 0.72;
    }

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
        revealed={true}
        accent={accent}
        shortcuts={shortcuts}
        interactive={false}
        useGlass={true}
        borderTone={tone}
        borderEmphasis="active"
        borderIntensity={1}
        style={{ zIndex: 40, transformOrigin: 'center bottom' }}
        className="!absolute inset-0"
      />
    </>
  );
}

interface DragState {
  active: boolean;
  dx: number;
  dy: number;
  rot: number;
  progress: number;
  committingKey: string | null;
}

const IDLE_DRAG: DragState = {
  active: false,
  dx: 0,
  dy: 0,
  rot: 0,
  progress: 0,
  committingKey: null,
};

export function FlashcardDeck({
  upcomingDeck,
  completedCount,
  totalCount,
  revealed,
  accent,
  shortcuts,
  hoveredRating,
  lastExitTransition,
  lastUndoEventId = 0,
  onExitTransitionComplete,
  onUndoAnimationComplete,
  onReveal,
  onRate,
  onSpeak,
  onToggleAccent,
  onSelectMnemonicIndex,
  onAppendMnemonic,
  onEditMnemonicAt,
}: FlashcardDeckProps) {
  const glass = useLiquidGlassEnabled();
  const deckSlotRef = useRef<HTMLDivElement | null>(null);
  const frontCardRef = useRef<HTMLDivElement | null>(null);
  const lastSeenUndoIdRef = useRef(0);
  const onUndoAnimationCompleteRef = useRef(onUndoAnimationComplete);
  onUndoAnimationCompleteRef.current = onUndoAnimationComplete;
  const [outgoingList, setOutgoingList] = useState<CardExitTransition[]>([]);
  const outgoingListRef = useRef<CardExitTransition[]>([]);
  // Ignore any exit transition that already existed before this deck mounted (e.g. after switching tabs)
  const lastSeenTransitionIdRef = useRef<string | null>(lastExitTransition?.id ?? null);
  const [drag, setDrag] = useState<DragState>(IDLE_DRAG);
  const lastDragPillRef = useRef<{
    text: string;
    tone: 'left' | 'right';
    ready: boolean;
  }>({
    text: '记得抛出 ↗',
    tone: 'right',
    ready: false,
  });

  const frontWord = upcomingDeck[0] ?? null;
  const frontCardKey = frontWord ? `${frontWord.id}-${frontWord.reviewCount}` : null;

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
    axisLock: 'none',
    moved: false,
    captured: false,
    cardKey: null,
  });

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

      // Never hijack clicks on inner interactive controls (accent/speak buttons, inputs),
      // while allowing swipes that start on drag-passthrough surfaces such as MnemonicBox.
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'button:not([data-drag-passthrough="true"]), a, input, textarea, [data-no-drag="true"]'
        )
      ) {
        return;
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
        axisLock: 'none',
        moved: false,
        captured: false,
        cardKey: frontCardKey,
      };
    },
    [frontWord, frontCardKey]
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
        // Gentle rubber-band resistance before reveal
        const dampX = Math.tanh(rawDx / 90) * 18;
        const dampY = Math.tanh(rawDy / 90) * 7;
        const dampRot = dampX * 0.06;
        g.dx = dampX;
        g.dy = dampY;
        g.rot = dampRot;
        setDrag({
          active: true,
          dx: dampX,
          dy: dampY,
          rot: dampRot,
          progress: 0,
          committingKey: null,
        });
        return;
      }

      const dx = Math.max(-210, Math.min(210, rawDx));
      const dy = Math.max(-52, Math.min(46, rawDy * 0.25));
      const rot = dx * 0.045;
      const progress = Math.min(1, Math.abs(dx) / DRAG_COMMIT_DISTANCE);

      g.dx = dx;
      g.dy = dy;
      g.rot = rot;

      setDrag({
        active: true,
        dx,
        dy,
        rot,
        progress,
        committingKey: null,
      });
    },
    [revealed]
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
        if (!revealed) {
          onReveal();
        }
        return;
      }

      if (!wasHorizontal || cancelled) {
        setDrag(IDLE_DRAG);
        return;
      }

      if (!revealed) {
        setDrag(IDLE_DRAG);
        return;
      }

      const passedDistance = Math.abs(finalDx) >= DRAG_COMMIT_DISTANCE;
      const passedFlick =
        Math.abs(finalDx) >= DRAG_FLICK_DISTANCE &&
        Math.abs(finalVelX) >= DRAG_FLICK_VELOCITY &&
        Math.sign(finalDx) === Math.sign(finalVelX);

      if (passedDistance || passedFlick) {
        const rating: ReviewRating = finalDx < 0 ? 1 : 3;
        // Park at release coordinates during the brief IndexedDB commit so handoff is seamless
        setDrag({
          active: false,
          dx: finalDx,
          dy: finalDy,
          rot: finalRot,
          progress: 1,
          committingKey: keyAtStart,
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
        setDrag(IDLE_DRAG);
      }
    },
    [revealed, onReveal, onRate, armClickSuppression]
  );

  // Derive active front card visual feedback (drag takes priority over button hover)
  const isFrontDragged =
    drag.active || Boolean(drag.committingKey && drag.committingKey === frontCardKey);
  const dragDir = drag.dx < -10 ? -1 : drag.dx > 10 ? 1 : 0;

  let frontTransform = 'translate3d(0, 0, 0) scale(1)';
  let frontBorderTone: CardTone | null = null;
  let frontBorderEmphasis: CardBorderEmphasis = 'active';
  let frontBorderIntensity = 0;

  if (frontWord) {
    if (isFrontDragged) {
      frontTransform = `translate3d(${drag.dx}px, ${drag.dy}px, 0) rotate(${drag.rot}deg)`;
      if (revealed && dragDir !== 0) {
        const dragRating: ReviewRating = dragDir < 0 ? 1 : 3;
        frontBorderTone = RATING_TONE[dragRating];
        frontBorderEmphasis = 'active';
        frontBorderIntensity = Math.min(1, 0.24 + drag.progress * 0.76);
      }
    } else if (revealed && hoveredRating !== null) {
      frontBorderTone = RATING_TONE[hoveredRating];
      frontBorderEmphasis = 'hover';
      frontBorderIntensity = 0.65;
    }
  }

  // Live top status pill (only visible while actively dragging a revealed card; never overlaps card text)
  const showDragPill = drag.active && revealed && dragDir !== 0 && drag.progress > 0.08;
  const dragReady = drag.progress >= 1;
  const rightWillTuck = frontWord ? willRatingRequeue(frontWord, 3) : false;

  if (showDragPill) {
    lastDragPillRef.current = {
      text: dragDir < 0 ? '↩ 插回重学' : rightWillTuck ? '↩ 巩固插回' : '记得抛出 ↗',
      tone: dragDir < 0 ? 'left' : 'right',
      ready: dragReady,
    };
  }

  const pillDisplay = lastDragPillRef.current;
  const dragPillToneClass = glass
    ? pillDisplay.tone === 'left'
      ? pillDisplay.ready
        ? 'bg-rose-500 text-white'
        : 'text-rose-600 dark:text-rose-300'
      : pillDisplay.ready
      ? 'bg-blue-600 text-white'
      : 'text-blue-600 dark:text-blue-300'
    : pillDisplay.tone === 'left'
    ? pillDisplay.ready
      ? 'border-rose-500 bg-rose-500 text-white shadow-md shadow-rose-500/20 dark:border-rose-400 dark:bg-rose-500 dark:text-white'
      : 'border-rose-500/35 bg-rose-50/92 text-rose-600 shadow-xs dark:border-rose-400/35 dark:bg-rose-950/88 dark:text-rose-300'
    : pillDisplay.ready
    ? 'border-blue-500 bg-blue-600 text-white shadow-md shadow-blue-500/20 dark:border-blue-400 dark:bg-blue-500 dark:text-white'
    : 'border-blue-500/35 bg-blue-50/92 text-blue-600 shadow-xs dark:border-blue-400/35 dark:bg-blue-950/88 dark:text-blue-300';
  const dragPillOffsetX = showDragPill
    ? Math.max(-22, Math.min(22, drag.dx * 0.14))
    : 0;

  // Render back-to-front so DOM stacking matches z-index cleanly
  const visibleDeck = upcomingDeck.slice(0, LAYER_STYLE.length);

  return (
    <div className="relative w-full pb-10">
      {/* Live Drag Status Pill */}
      {glass ? (
        <div
          aria-hidden="true"
          data-glass-host=""
          style={{
            opacity: showDragPill ? Math.min(1, drag.progress * 1.25) : 0,
            transform: `translate3d(calc(-50% + ${dragPillOffsetX.toFixed(1)}px), ${
              showDragPill ? 0 : 6
            }px, 0) scale(${showDragPill ? (dragReady ? 1.04 : 0.96 + drag.progress * 0.04) : 0.92})`,
          }}
          className={`pointer-events-none absolute -top-12 md:-top-13 left-1/2 z-50 inline-flex h-8 items-center whitespace-nowrap rounded-full px-4 text-[12.5px] font-semibold tracking-wide transition-[opacity,transform] duration-100 ${dragPillToneClass}`}
        >
          <GlassLayer
            material={pillDisplay.ready ? 'tinted' : 'clear'}
            swell={false}
            pull={false}
            live={showDragPill}
          />
          <span className="relative z-10 text-trim">{pillDisplay.text}</span>
        </div>
      ) : (
        <div
          aria-hidden="true"
          style={{
            opacity: showDragPill ? Math.min(1, drag.progress * 1.25) : 0,
            transform: `translate3d(calc(-50% + ${dragPillOffsetX.toFixed(1)}px), ${
              showDragPill ? 0 : 6
            }px, 0) scale(${showDragPill ? (dragReady ? 1.04 : 0.96 + drag.progress * 0.04) : 0.92})`,
          }}
          className={`pointer-events-none absolute -top-11 md:-top-12 left-1/2 z-50 inline-flex items-center whitespace-nowrap rounded-full border px-3.5 py-1 text-[12.5px] font-semibold tracking-wide backdrop-blur-md transition-[opacity,transform,background-color,border-color,color,box-shadow] duration-100 ${dragPillToneClass}`}
        >
          <span className="text-trim">{pillDisplay.text}</span>
        </div>
      )}

      {/* Stacked Card Deck Slot */}
      <div
        ref={deckSlotRef}
        className="relative h-[388px] md:h-[420px] w-full"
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
                accent={accent}
                shortcuts={shortcuts}
                interactive={true}
                dragging={drag.active}
                borderTone={frontBorderTone}
                borderEmphasis={frontBorderEmphasis}
                borderIntensity={frontBorderIntensity}
                onClickCapture={handleFrontClickCapture}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={(e) => finishPointer(e, false)}
                onPointerCancel={(e) => finishPointer(e, true)}
                onReveal={onReveal}
                onSpeak={onSpeak}
                onToggleAccent={onToggleAccent}
                onSelectMnemonicIndex={onSelectMnemonicIndex}
                onAppendMnemonic={onAppendMnemonic}
                onEditMnemonicAt={onEditMnemonicAt}
                style={{
                  zIndex: LAYER_STYLE[0].z,
                  transform: frontTransform,
                  touchAction: 'none',
                  transition: isFrontDragged
                    ? 'none'
                    : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease, border-color 150ms ease, box-shadow 150ms ease',
                }}
                className={`!absolute inset-0 ${
                  drag.active ? '!cursor-grabbing' : ''
                }`}
              />
            );
          }

          // Background deck layers: smoothly lift forward with parallax while top card is dragged
          const cur = LAYER_STYLE[layerIdx];
          const prev = LAYER_STYLE[layerIdx - 1];
          const liftT = drag.active && revealed ? drag.progress * 0.65 : 0;
          const y = cur.y + (prev.y - cur.y) * liftT;
          const scale = cur.scale + (prev.scale - cur.scale) * liftT;
          const opacity = cur.opacity + (prev.opacity - cur.opacity) * liftT;

          return (
            <Flashcard
              key={cardKey}
              word={word}
              completedCount={completedCount + layerIdx}
              totalCount={totalCount}
              revealed={false}
              accent={accent}
              shortcuts={shortcuts}
              interactive={false}
              useGlass={true}
              skipGlassBackdrop={!(drag.active && layerIdx === 1)}
              dimBody={true}
              hideContent={layerIdx >= 2}
              style={{
                zIndex: cur.z,
                transformOrigin: 'center bottom',
                transform: `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`,
                opacity: Number(opacity.toFixed(3)),
                transition:
                  drag.active && revealed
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
            accent={accent}
            shortcuts={shortcuts}
            onTuckLanded={handleTuckLanded}
            onComplete={handleOutgoingComplete}
          />
        ))}
      </div>
    </div>
  );
}
