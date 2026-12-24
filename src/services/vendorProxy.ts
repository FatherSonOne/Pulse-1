// PR-155 — browser side of the `vendor-proxy` edge function.
//
// AssemblyAI and ElevenLabs keys never reach the browser any more. Every call
// goes through vendor-proxy, which reads the signed-in user's key from Vault
// (or a server secret fallback) and forwards an allow-listed request.
// Keys are saved and removed with the save_/delete_user_vendor_key RPCs; the
// browser can only see which vendors have a key and its short hint.

import { supabase } from './supabase';

export type VendorId = 'assemblyai' | 'elevenlabs';

export type VendorAction =
  | 'status'
  | 'assemblyai.upload'
  | 'assemblyai.transcript'
  | 'assemblyai.poll'
  | 'assemblyai.lemur'
  | 'assemblyai.realtime_token'
  | 'elevenlabs.voices'
  | 'elevenlabs.tts';

export interface VendorKeyStatus {
  assemblyai: boolean;
  elevenlabs: boolean;
}

export interface SavedVendorKey {
  vendor: VendorId;
  key_hint: string;
  updated_at: string;
}

export class VendorProxyError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'VendorProxyError';
  }
}

// supabase-js puts the failed Response on `error.context` (older builds used
// `error.context.response`). Pull a readable message out of either.
async function readInvokeError(error: unknown): Promise<VendorProxyError> {
  const fallback = error instanceof Error ? error.message : 'Vendor request failed';
  const ctx = (error as { context?: unknown })?.context;
  const resp =
    ctx instanceof Response
      ? ctx
      : (ctx as { response?: unknown } | undefined)?.response instanceof Response
        ? ((ctx as { response: Response }).response)
        : undefined;
  if (!resp) return new VendorProxyError(fallback);
  try {
    const body: unknown = await resp.clone().json();
    const b = body as { error?: unknown; message?: unknown; detail?: unknown };
    if (b.error === 'no_key') {
      return new VendorProxyError('No API key saved for this service. Add one in Settings > Developer Tools.', resp.status);
    }
    const text =
      typeof b.error === 'string'
        ? b.error
        : typeof (b.error as { message?: unknown })?.message === 'string'
          ? (b.error as { message: string }).message
          : typeof b.message === 'string'
            ? b.message
            : typeof b.detail === 'string'
              ? b.detail
              : fallback;
    return new VendorProxyError(text, resp.status);
  } catch {
    return new VendorProxyError(fallback, resp.status);
  }
}

export async function callVendor<T>(
  action: VendorAction,
  body?: Record<string, unknown> | Blob | File,
): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('vendor-proxy', {
    method: 'POST',
    headers: { 'x-vendor-action': action },
    body: body ?? {},
  });
  if (error) throw await readInvokeError(error);
  return data as T;
}

/** Which vendors have a usable key for the signed-in user (own key or server fallback). */
export async function getVendorKeyStatus(): Promise<VendorKeyStatus> {
  try {
    return await callVendor<VendorKeyStatus>('status');
  } catch {
    return { assemblyai: false, elevenlabs: false };
  }
}

export function keyHint(key: string): string {
  const trimmed = key.trim();
  return `••••${trimmed.slice(-4)}`;
}

export async function saveVendorKey(vendor: VendorId, key: string): Promise<void> {
  const trimmed = key.trim();
  const { error } = await supabase.rpc('save_user_vendor_key', {
    p_vendor: vendor,
    p_key: trimmed,
    p_hint: keyHint(trimmed),
  });
  if (error) throw new VendorProxyError(error.message);
}

export async function deleteVendorKey(vendor: VendorId): Promise<void> {
  const { error } = await supabase.rpc('delete_user_vendor_key', { p_vendor: vendor });
  if (error) throw new VendorProxyError(error.message);
}

export async function listSavedVendorKeys(): Promise<SavedVendorKey[]> {
  const { data, error } = await supabase
    .from('user_vendor_keys')
    .select('vendor, key_hint, updated_at');
  if (error) return [];
  return (data ?? []) as SavedVendorKey[];
}

/** Old browser-storage slots that held these keys before PR-155. */
export const LEGACY_VENDOR_KEY_SLOTS: Record<VendorId, string> = {
  assemblyai: 'assemblyai_api_key',
  elevenlabs: 'elevenlabs_api_key',
};

/** Fields in the `pulse_settings` JSON that held these keys before PR-155. */
const LEGACY_SETTINGS_FIELDS: Record<VendorId, string> = {
  assemblyai: 'assemblyaiApiKey',
  elevenlabs: 'elevenlabsApiKey',
};
const SETTINGS_STORAGE_KEY = 'pulse_settings';

function readLegacySettings(storage: Storage): Record<string, unknown> | null {
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * One-time move: any key still sitting in browser storage (its own slot or the
 * pulse_settings JSON) is saved to the server, then wiped from the browser.
 * A key that fails to save stays put so nothing is lost; it is retried on the
 * next visit.
 */
export async function migrateLegacyVendorKeys(storage: Storage = localStorage): Promise<VendorId[]> {
  const moved: VendorId[] = [];
  const settings = readLegacySettings(storage);
  let settingsChanged = false;

  for (const vendor of Object.keys(LEGACY_VENDOR_KEY_SLOTS) as VendorId[]) {
    const slot = LEGACY_VENDOR_KEY_SLOTS[vendor];
    const field = LEGACY_SETTINGS_FIELDS[vendor];
    const fromSlot = storage.getItem(slot)?.trim() ?? '';
    const fromSettings = typeof settings?.[field] === 'string' ? (settings[field] as string).trim() : '';
    const legacy = fromSlot || fromSettings;

    if (legacy) {
      try {
        await saveVendorKey(vendor, legacy);
        moved.push(vendor);
      } catch (e) {
        console.warn(`[vendorProxy] could not move the saved ${vendor} key to the server yet`, e);
        continue;
      }
    }
    storage.removeItem(slot);
    if (settings && fromSettings) {
      settings[field] = '';
      settingsChanged = true;
    }
  }

  if (settings && settingsChanged) {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  }
  return moved;
}
