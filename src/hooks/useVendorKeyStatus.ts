// PR-155 — which voice vendors (AssemblyAI, ElevenLabs) the signed-in user
// can use. Keys live server-side, so the browser only learns yes/no.

import { useEffect, useState } from 'react';
import { getVendorKeyStatus, type VendorKeyStatus } from '../services/vendorProxy';

const NONE: VendorKeyStatus = { assemblyai: false, elevenlabs: false };

export function useVendorKeyStatus(): VendorKeyStatus & { loading: boolean } {
  const [status, setStatus] = useState<VendorKeyStatus>(NONE);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    getVendorKeyStatus().then((next) => {
      if (cancelled) return;
      setStatus(next);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return { ...status, loading };
}
