import i18n from '../i18n';
import { pulseToast } from '../components/toast/pulseToast';

// Contacts toasts, rendered as Pulse Signal Strips (see components/toast).

export function showScopeLossToast(onReconnect: () => void): void {
  pulseToast({
    kind: 'warning',
    message: i18n.t('contacts.scopeLossToast.title'),
    detail: i18n.t('contacts.scopeLossToast.body'),
    duration: 6000,
    actions: [
      { label: i18n.t('contacts.scopeLossToast.cta'), variant: 'primary', onClick: onReconnect },
      { label: i18n.t('contacts.scopeLossToast.dismiss'), variant: 'ghost' },
    ],
  });
}

export function showImportErrorToast(message: string): void {
  pulseToast({ kind: 'error', message, duration: 5000 });
}
