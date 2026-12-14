// App update toast — shown when a new service worker has installed (main.tsx)
// or when Settings › About finds a waiting update. The production worker
// (VitePWA generateSW, registerType autoUpdate) usually activates on its own,
// so Reload is normally a plain reload. If a worker is still waiting, Reload
// asks it to take over (SKIP_WAITING) and reloads on controllerchange, with a
// timed fallback so the button never dead-ends.
import i18n from '../../i18n';
import { pulseToast } from './pulseToast';

const APP_UPDATE_TOAST_ID = 'pulse-app-update';
const TAKEOVER_TIMEOUT_MS = 3000;

export function applyAppUpdate(registration?: ServiceWorkerRegistration | null): void {
  const waiting = registration?.waiting;
  if (!waiting || !('serviceWorker' in navigator)) {
    window.location.reload();
    return;
  }
  let reloaded = false;
  const reload = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', reload, { once: true });
  waiting.postMessage({ type: 'SKIP_WAITING' });
  window.setTimeout(reload, TAKEOVER_TIMEOUT_MS);
}

/** Opens (or refreshes in place) the single app update toast. */
export function showAppUpdateToast(registration?: ServiceWorkerRegistration | null): string {
  return pulseToast({
    id: APP_UPDATE_TOAST_ID,
    kind: 'update',
    message: i18n.t('pulseToast.update.message'),
    detail: i18n.t('pulseToast.update.detail'),
    duration: Infinity,
    actions: [
      {
        label: i18n.t('pulseToast.update.reload'),
        variant: 'primary',
        dismiss: false,
        onClick: () => applyAppUpdate(registration),
      },
      { label: i18n.t('pulseToast.update.later'), variant: 'ghost' },
    ],
  });
}
