// Supabase Edge Function — AssemblyAI + ElevenLabs proxy (PR-155).
//
// The browser used to hold both vendor keys in localStorage and call the
// vendors directly. Now it calls this function, which:
//   1. checks the caller's Supabase session,
//   2. reads the caller's own key from Vault (public.read_user_vendor_key_for,
//      service_role only) and falls back to the ASSEMBLYAI_API_KEY /
//      ELEVENLABS_API_KEY function secrets when the user has none,
//   3. forwards an allow-listed request to the vendor.
//
// The action is chosen by the `x-vendor-action` header:
//   status                    JSON  → { assemblyai: boolean, elevenlabs: boolean }
//   assemblyai.upload         raw audio body → { upload_url }
//   assemblyai.transcript     JSON { audio_url, options? } → transcript (queued)
//   assemblyai.poll           JSON { id } → transcript
//   assemblyai.lemur          JSON { transcript_ids, prompt, final_model? } → LeMUR response
//   assemblyai.realtime_token JSON { expires_in? } → { token }
//   elevenlabs.voices         JSON {} → { voices }
//   elevenlabs.tts            JSON { text, voice_id?, model_id?, voice_settings? } → audio/mpeg

import { serve } from 'https://deno.land/std@0.208.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.39.0';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const ASSEMBLYAI = 'https://api.assemblyai.com';
const ELEVENLABS = 'https://api.elevenlabs.io';

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;
const MAX_TTS_CHARS = 5000;
const MAX_PROMPT_CHARS = 20000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TRANSCRIPT_OPTIONS = new Set([
  'language_code',
  'punctuate',
  'speaker_labels',
  'speakers_expected',
  'sentiment_analysis',
]);

type Vendor = 'assemblyai' | 'elevenlabs';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-vendor-action',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

// Pass the vendor's answer through, keeping its status and content type.
const relay = async (res: Response) =>
  new Response(await res.arrayBuffer(), {
    status: res.status,
    headers: { ...CORS, 'Content-Type': res.headers.get('Content-Type') || 'application/json' },
  });

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  // ── Auth ────────────────────────────────────────────────────────
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return json({ error: 'unauthorized' }, 401);
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);
  const { data: { user }, error: authErr } = await admin.auth.getUser(authHeader.slice(7));
  if (authErr || !user) return json({ error: 'unauthorized' }, 401);

  const keyFor = async (vendor: Vendor): Promise<string | null> => {
    const { data, error } = await admin.rpc('read_user_vendor_key_for', {
      p_user_id: user.id,
      p_vendor: vendor,
    });
    if (error) console.error(`[vendor-proxy] key read failed vendor=${vendor}:`, error.message);
    if (typeof data === 'string' && data.length > 0) return data;
    const fallback = Deno.env.get(vendor === 'assemblyai' ? 'ASSEMBLYAI_API_KEY' : 'ELEVENLABS_API_KEY');
    return fallback && fallback.length > 0 ? fallback : null;
  };

  const action = req.headers.get('x-vendor-action') ?? '';
  const vendor: Vendor | null = action.startsWith('assemblyai.')
    ? 'assemblyai'
    : action.startsWith('elevenlabs.')
      ? 'elevenlabs'
      : null;

  if (action === 'status') {
    const [a, e] = await Promise.all([keyFor('assemblyai'), keyFor('elevenlabs')]);
    return json({ assemblyai: a !== null, elevenlabs: e !== null });
  }
  if (!vendor) return json({ error: 'unknown_action' }, 400);

  const key = await keyFor(vendor);
  if (!key) return json({ error: 'no_key', vendor }, 412);

  // Raw upload streams straight through; everything else is JSON.
  if (action === 'assemblyai.upload') {
    const size = Number(req.headers.get('Content-Length') ?? '0');
    if (size > MAX_UPLOAD_BYTES) return json({ error: 'file_too_large', max: MAX_UPLOAD_BYTES }, 413);
    if (!req.body) return json({ error: 'empty_body' }, 400);
    console.log(`[vendor-proxy] user=${user.id} action=${action} size=${size}`);
    return relay(await fetch(`${ASSEMBLYAI}/v2/upload`, {
      method: 'POST',
      headers: { Authorization: key, 'Content-Type': 'application/octet-stream' },
      body: req.body,
    }));
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  console.log(`[vendor-proxy] user=${user.id} action=${action}`);

  switch (action) {
    case 'assemblyai.transcript': {
      const audioUrl = body.audio_url;
      if (typeof audioUrl !== 'string' || !audioUrl.startsWith('https://cdn.assemblyai.com/')) {
        return json({ error: 'audio_url must come from assemblyai.upload' }, 400);
      }
      const payload: Record<string, unknown> = { audio_url: audioUrl };
      const options = (body.options ?? {}) as Record<string, unknown>;
      for (const [k, v] of Object.entries(options)) {
        if (TRANSCRIPT_OPTIONS.has(k) && v !== undefined && v !== null) payload[k] = v;
      }
      return relay(await fetch(`${ASSEMBLYAI}/v2/transcript`, {
        method: 'POST',
        headers: { Authorization: key, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }));
    }
    case 'assemblyai.poll': {
      const id = body.id;
      if (typeof id !== 'string' || !ID_RE.test(id)) return json({ error: 'invalid_id' }, 400);
      return relay(await fetch(`${ASSEMBLYAI}/v2/transcript/${id}`, {
        headers: { Authorization: key },
      }));
    }
    case 'assemblyai.lemur': {
      const ids = body.transcript_ids;
      const prompt = body.prompt;
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 10 ||
          !ids.every((i) => typeof i === 'string' && ID_RE.test(i))) {
        return json({ error: 'invalid_transcript_ids' }, 400);
      }
      if (typeof prompt !== 'string' || prompt.length === 0 || prompt.length > MAX_PROMPT_CHARS) {
        return json({ error: 'invalid_prompt' }, 400);
      }
      const payload: Record<string, unknown> = { transcript_ids: ids, prompt };
      if (typeof body.final_model === 'string') payload.final_model = body.final_model;
      return relay(await fetch(`${ASSEMBLYAI}/lemur/v3/generate/task`, {
        method: 'POST',
        headers: { Authorization: key, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }));
    }
    case 'assemblyai.realtime_token': {
      const requested = Number(body.expires_in ?? 3600);
      const expiresIn = Number.isFinite(requested) ? Math.min(Math.max(requested, 60), 3600) : 3600;
      return relay(await fetch(`${ASSEMBLYAI}/v2/realtime/token`, {
        method: 'POST',
        headers: { Authorization: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ expires_in: expiresIn }),
      }));
    }
    case 'elevenlabs.voices': {
      return relay(await fetch(`${ELEVENLABS}/v1/voices`, {
        headers: { 'xi-api-key': key },
      }));
    }
    case 'elevenlabs.tts': {
      const text = body.text;
      const voiceId = body.voice_id ?? '21m00Tcm4TlvDq8ikWAM';
      if (typeof text !== 'string' || text.trim().length === 0 || text.length > MAX_TTS_CHARS) {
        return json({ error: 'invalid_text', max: MAX_TTS_CHARS }, 400);
      }
      if (typeof voiceId !== 'string' || !ID_RE.test(voiceId)) return json({ error: 'invalid_voice_id' }, 400);
      return relay(await fetch(`${ELEVENLABS}/v1/text-to-speech/${voiceId}`, {
        method: 'POST',
        headers: { Accept: 'audio/mpeg', 'Content-Type': 'application/json', 'xi-api-key': key },
        body: JSON.stringify({
          text,
          model_id: typeof body.model_id === 'string' ? body.model_id : 'eleven_monolingual_v1',
          voice_settings: body.voice_settings ?? { stability: 0.5, similarity_boost: 0.5 },
        }),
      }));
    }
    default:
      return json({ error: 'unknown_action' }, 400);
  }
});
