/**
 * Base URL of the Pulse auxiliary Express backend (server.js).
 * Handles Slack/Twilio proxying, Gmail token refresh, and CRM OAuth callbacks.
 * Set VITE_BACKEND_URL to the deployed backend origin (no trailing slash) in production;
 * defaults to the local dev server in development only.
 */

/** Dev-only fallback: the local Express server. */
export const DEV_BACKEND_URL = 'http://localhost:3003';

/**
 * PR-048: production builds without VITE_BACKEND_URL used to fall back to
 * localhost:3003, so token refresh and Slack replies silently hit the user's
 * own machine. They now point at a reserved `.invalid` host (RFC 2606 — it
 * never resolves), so every call fails at once with the cause in its URL, and
 * an error is logged at load.
 */
export const UNCONFIGURED_BACKEND_URL = 'https://backend-url-not-configured.invalid';

export function resolveBackendUrl(configured: string | undefined, isDev: boolean): string {
  const trimmed = configured?.trim().replace(/\/+$/, '');
  if (trimmed) return trimmed;
  return isDev ? DEV_BACKEND_URL : UNCONFIGURED_BACKEND_URL;
}

export const BACKEND_URL: string = resolveBackendUrl(
  import.meta.env.VITE_BACKEND_URL,
  Boolean(import.meta.env.DEV),
);

if (BACKEND_URL === UNCONFIGURED_BACKEND_URL) {
  console.error(
    '[config] VITE_BACKEND_URL is not set in this build. Calendar token refresh, ' +
      'Slack, Twilio, Gmail refresh and CRM OAuth calls will fail until it is.',
  );
}
