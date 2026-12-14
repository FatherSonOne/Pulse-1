// PulseToaster — the app-wide toast host. Replaces react-hot-toast's default
// <Toaster> so every existing toast()/toast.success()/toast.error()/
// toast.loading() call renders as a Pulse Signal Strip with no call-site edits.
//
// Behaviour:
// - Default position is bottom-centre, above the phone bottom bar
//   (var(--pulse-bottom-bar)). A toast that passes its own `position`
//   (e.g. the meeting room's bottom-right) keeps it.
// - Several toasts at once collapse to the newest one with ghost plates and a
//   "+N" count behind it; hover or keyboard focus fans the stack out and
//   pauses every timer.
// - toast.custom() content is rendered as-is inside the same stack.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { resolveValue, useToaster, type Toast, type ToastPosition } from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { SignalStrip, type PulseToastKind } from './SignalStrip';
import './pulse-toast.css';

const DEFAULT_POSITION: ToastPosition = 'bottom-center';
/** Ghost plates drawn behind the front toast when collapsed. */
const MAX_GHOSTS = 2;

const TYPE_TO_KIND: Record<Exclude<Toast['type'], 'custom'>, PulseToastKind> = {
  success: 'success',
  error: 'error',
  loading: 'loading',
  blank: 'neutral',
};

function ToastContent({ toast: t }: { toast: Toast }) {
  const message = resolveValue(t.message, t);
  if (t.type === 'custom') return <>{message}</>;
  return (
    <SignalStrip
      toastId={t.id}
      kind={TYPE_TO_KIND[t.type]}
      message={message}
      icon={t.icon ?? undefined}
      dismissible={t.type !== 'loading'}
    />
  );
}

function ToastItem({ toast: t }: { toast: Toast }) {
  return (
    <div
      className={`pulse-toast-item ${t.visible ? 'is-visible' : 'is-leaving'}`}
      role={t.ariaProps.role}
      aria-live={t.ariaProps['aria-live']}
    >
      <ToastContent toast={t} />
    </div>
  );
}

interface ToastStackProps {
  position: ToastPosition;
  toasts: Toast[];
  onPause: () => void;
  onResume: () => void;
}

function ToastStack({ position, toasts, onPause, onResume }: ToastStackProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const visibleCount = toasts.filter((x) => x.visible).length;
  // useToaster returns newest first. Collapsed: only the newest shows (it may
  // be mid-exit, which keeps the exit animation intact).
  const shown = expanded ? toasts : toasts.slice(0, 1);
  const ghosts = expanded ? 0 : Math.min(Math.max(visibleCount - 1, 0), MAX_GHOSTS);
  const isTop = position.startsWith('top');

  // Pause/resume are global in react-hot-toast; guard so repeated focus or
  // hover events don't reset the pause clock, and never leave timers paused
  // if the stack unmounts while open (that would freeze every later toast).
  const pausedRef = useRef(false);
  const resumeRef = useRef(onResume);
  resumeRef.current = onResume;
  const open = () => {
    setExpanded(true);
    if (!pausedRef.current) {
      pausedRef.current = true;
      onPause();
    }
  };
  const close = () => {
    setExpanded(false);
    if (pausedRef.current) {
      pausedRef.current = false;
      onResume();
    }
  };
  useEffect(
    () => () => {
      if (pausedRef.current) resumeRef.current();
    },
    []
  );

  return (
    <section
      className={`pulse-toaster pulse-toaster--${position}${isTop ? ' is-top' : ''}${
        expanded ? ' is-expanded' : ''
      }`}
      aria-label={t('pulseToast.region')}
    >
      <div
        className="pulse-toaster-stack"
        onMouseEnter={open}
        onMouseLeave={close}
        onFocus={open}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
        }}
      >
        {Array.from({ length: ghosts }, (_, i) => (
          <span key={i} className={`pulse-toast-ghost pulse-toast-ghost--${i + 1}`} aria-hidden="true" />
        ))}
        {shown.map((toastItem) => (
          <ToastItem key={toastItem.id} toast={toastItem} />
        ))}
        {ghosts > 0 && (
          <span className="pulse-toast-count">{t('pulseToast.more', { count: visibleCount - 1 })}</span>
        )}
      </div>
    </section>
  );
}

export function PulseToaster() {
  const { toasts, handlers } = useToaster({ removeDelay: 200 });

  const groups = useMemo(() => {
    const byPosition = new Map<ToastPosition, Toast[]>();
    for (const toastItem of toasts) {
      const position = toastItem.position ?? DEFAULT_POSITION;
      const list = byPosition.get(position) ?? [];
      list.push(toastItem);
      byPosition.set(position, list);
    }
    return Array.from(byPosition.entries());
  }, [toasts]);

  if (groups.length === 0) return null;

  return (
    <>
      {groups.map(([position, list]) => (
        <ToastStack
          key={position}
          position={position}
          toasts={list}
          onPause={handlers.startPause}
          onResume={handlers.endPause}
        />
      ))}
    </>
  );
}

export default PulseToaster;
