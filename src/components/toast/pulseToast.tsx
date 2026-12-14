// pulseToast — open a Signal Strip toast with a kind chip, detail line,
// actions or Undo. Plain toast.success / toast.error calls keep working and
// already render as a Signal Strip through PulseToaster; reach for this helper
// when a toast needs buttons or a specific kind (warning, info, update, ai).
import React from 'react';
import toast from 'react-hot-toast';
import { SignalStrip, type PulseToastAction, type PulseToastKind } from './SignalStrip';

export type { PulseToastAction, PulseToastKind } from './SignalStrip';

export interface PulseToastOptions {
  message: React.ReactNode;
  kind?: PulseToastKind;
  label?: string | null;
  detail?: React.ReactNode;
  icon?: React.ReactNode;
  actions?: PulseToastAction[];
  undo?: { onUndo: () => void; label?: string };
  /** ms; Infinity keeps it until dismissed. Default 4s, 8s with actions or Undo. */
  duration?: number;
  /** Reuse an id to replace an existing toast in place (e.g. loading → done). */
  id?: string;
  dismissible?: boolean;
  /** Called when the user presses the dismiss button. */
  onDismiss?: () => void;
}

const ASSERTIVE_KINDS: ReadonlySet<PulseToastKind> = new Set(['error', 'warning']);

export function pulseToast(options: PulseToastOptions): string {
  const kind = options.kind ?? 'neutral';
  const interactive = Boolean(options.undo || (options.actions && options.actions.length > 0));
  const assertive = ASSERTIVE_KINDS.has(kind);
  return toast.custom(
    (t) => (
      <SignalStrip
        toastId={t.id}
        kind={kind}
        message={options.message}
        label={options.label}
        detail={options.detail}
        icon={options.icon}
        actions={options.actions}
        undo={options.undo}
        dismissible={options.dismissible}
        onDismiss={options.onDismiss}
      />
    ),
    {
      id: options.id,
      duration: options.duration ?? (interactive ? 8000 : 4000),
      ariaProps: assertive
        ? { role: 'alert', 'aria-live': 'assertive' }
        : { role: 'status', 'aria-live': 'polite' },
    }
  );
}

export default pulseToast;
