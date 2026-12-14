// SignalStrip — the one Pulse toast surface (design: /pulse-design "A · Signal
// Strip", picked 2026-12-14). A single-line hairline strip: kind icon, mono
// kind chip, message, optional detail, optional Undo and action buttons, and a
// dismiss button. Rendered by PulseToaster for every react-hot-toast call and
// by pulseToast() for richer toasts. Styles live in pulse-toast.css and only
// consume var(--pulse-*) tokens.
import React from 'react';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { AlertCircle, AlertTriangle, Check, Download, Info, Undo2, X } from 'lucide-react';

export type PulseToastKind =
  | 'success'
  | 'error'
  | 'warning'
  | 'info'
  | 'loading'
  | 'neutral'
  | 'update'
  | 'ai';

export interface PulseToastAction {
  label: string;
  /** Omit for a plain dismiss button (Later, Cancel). */
  onClick?: () => void;
  /** primary = solid rose CTA (use at most one), secondary = hairline, ghost = quiet. */
  variant?: 'primary' | 'secondary' | 'ghost';
  /** Dismiss the toast after the click. Defaults to true. */
  dismiss?: boolean;
}

export interface SignalStripProps {
  toastId: string;
  kind: PulseToastKind;
  message: React.ReactNode;
  /** Short mono chip. Defaults to the kind's label; pass null to hide it. */
  label?: string | null;
  detail?: React.ReactNode;
  /** Replaces the kind icon (keeps callers' custom icons working). */
  icon?: React.ReactNode;
  actions?: PulseToastAction[];
  undo?: { onUndo: () => void; label?: string };
  dismissible?: boolean;
  /** Called when the user presses the dismiss button. */
  onDismiss?: () => void;
}

const KIND_ICON: Record<PulseToastKind, React.ReactNode> = {
  success: <Check className="w-3 h-3" strokeWidth={3} />,
  error: <AlertCircle className="w-3 h-3" strokeWidth={2.6} />,
  warning: <AlertTriangle className="w-3 h-3" strokeWidth={2.6} />,
  info: <Info className="w-3 h-3" strokeWidth={2.6} />,
  loading: <span className="pulse-toast-spinner" aria-hidden="true" />,
  neutral: <Check className="w-3 h-3" strokeWidth={3} />,
  update: <Download className="w-3 h-3" strokeWidth={2.6} />,
  ai: <span className="pulse-toast-ai-dot" aria-hidden="true" />,
};

/** Kinds that show a chip by default; neutral toasts stay a plain line. */
const DEFAULT_LABEL_KINDS: ReadonlySet<PulseToastKind> = new Set([
  'success',
  'error',
  'warning',
  'info',
  'loading',
  'update',
  'ai',
]);

export const SignalStrip: React.FC<SignalStripProps> = ({
  toastId,
  kind,
  message,
  label,
  detail,
  icon,
  actions,
  undo,
  dismissible = true,
  onDismiss,
}) => {
  const { t } = useTranslation();
  const chip =
    label === null
      ? null
      : label ?? (DEFAULT_LABEL_KINDS.has(kind) ? t(`pulseToast.kind.${kind}`) : null);
  const hasActions = Boolean(actions && actions.length > 0);
  const iconNode = icon ?? KIND_ICON[kind];
  const isGlyph = typeof icon === 'string';

  return (
    <div className={`pulse-toast pulse-toast--${kind}`}>
      <span className={`pulse-toast-icon${isGlyph ? ' is-glyph' : ''}`} aria-hidden="true">
        {iconNode}
      </span>
      {chip && <span className="pulse-toast-chip">{chip}</span>}
      <span className="pulse-toast-text">
        <span className="pulse-toast-message">{message}</span>
        {detail && <span className="pulse-toast-detail">{detail}</span>}
      </span>
      {undo && (
        <>
          <span className="pulse-toast-divider" aria-hidden="true" />
          <button
            type="button"
            className="pulse-toast-undo"
            onClick={() => {
              undo.onUndo();
              toast.dismiss(toastId);
            }}
          >
            <Undo2 className="w-3 h-3" strokeWidth={2.6} aria-hidden="true" />
            <span>{undo.label ?? t('pulseToast.undo')}</span>
          </button>
        </>
      )}
      {hasActions && (
        <>
          <span className="pulse-toast-divider" aria-hidden="true" />
          <span className="pulse-toast-actions">
            {actions!.map((action) => (
              <button
                key={action.label}
                type="button"
                className={`pulse-toast-btn pulse-toast-btn--${action.variant ?? 'secondary'}`}
                onClick={() => {
                  action.onClick?.();
                  if (action.dismiss !== false) toast.dismiss(toastId);
                }}
              >
                {action.label}
              </button>
            ))}
          </span>
        </>
      )}
      {dismissible && (
        <button
          type="button"
          className="pulse-toast-close"
          aria-label={t('pulseToast.dismiss')}
          onClick={() => {
            onDismiss?.();
            toast.dismiss(toastId);
          }}
        >
          <X className="w-3 h-3" strokeWidth={2.4} aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

export default SignalStrip;
