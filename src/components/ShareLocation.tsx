import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Crosshair, Loader2, MapPin, X } from 'lucide-react';
import { supabase } from '@/src/lib/supabase';
import { store } from '@/src/lib/clientApp';
import { formatClock, formatUAETime } from '@/src/lib/utils';
import { orgBrand } from '@/src/lib/org';

// ==========================================
// "Share my exact location" on a client link
// ==========================================
// The person at a stop knows exactly where the driver should come (the right
// villa, gate or loading bay). One tap sends the phone's GPS fix, which
// becomes that stop's pin for the driver (share_my_location). Shown until the
// driver arrives there. Prominent when the stop has no pin yet, a small link
// when it has one.
//
// The client can't undo a share (only dispatch can move the pin back), so
// every share goes through a confirm sheet first. Dispatch can also ask for
// the location (request_client_location): the link then pops up the same
// sheet on its own (LocationRequest).

type Fix = { lat: number; lng: number; accuracy: number };

/** Best GPS fix within a few seconds: stops early once it's within 25 m. */
function bestFix(): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !navigator.geolocation) { reject(new Error('unavailable')); return; }
    let best: Fix | null = null;
    let id = 0;
    const finish = () => {
      navigator.geolocation.clearWatch(id);
      window.clearTimeout(timer);
      if (best) resolve(best); else reject(new Error('timeout'));
    };
    const timer = window.setTimeout(finish, 8000);
    id = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (!best || coords.accuracy < best.accuracy) best = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy };
        if (best.accuracy <= 25) finish();
      },
      err => {
        navigator.geolocation.clearWatch(id);
        window.clearTimeout(timer);
        if (best) resolve(best);
        else reject(new Error(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable'));
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 },
    );
  });
}

const MESSAGES: Record<string, string> = {
  denied: 'Location is blocked for this page. Allow location in your browser settings, then try again.',
  unavailable: 'We couldn’t get your location. Turn on location (precise) and try again.',
  timeout: 'Your phone took too long to find you. Step outside or near a window and try again.',
  inaccurate: 'Your location isn’t precise enough yet. Turn on precise location, step outside and try again.',
  driver_arrived: 'The driver is already there, so the location can’t be changed now.',
  closed: 'This job is finished, so the location can’t be changed.',
  not_supported: 'This link can’t change the location. Please send it to dispatch on WhatsApp.',
};

/** Sends the phone's fix as this link's pin. Shared by the button and the request popup. */
function useShareLocation(token: string, onShared: () => void, disabled?: boolean) {
  const key = `nokael_pin_shared_${token}`;
  const [sharedAt, setSharedAt] = useState<string | null>(() => store.get(key));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const share = async (): Promise<boolean> => {
    if (busy || disabled) return false;
    setBusy(true);
    setError(null);
    try {
      const fix = await bestFix();
      const { data, error: err } = await supabase.rpc('share_my_location', {
        p_token: token, p_lat: fix.lat, p_lng: fix.lng, p_accuracy_m: fix.accuracy,
      });
      const res = data as { ok?: boolean; error?: string; shared_at?: string } | null;
      if (err || !res?.ok) throw new Error(res?.error || 'unavailable');
      const at = res.shared_at || new Date().toISOString();
      store.set(key, at);
      setSharedAt(at);
      onShared();
      return true;
    } catch (e) {
      const code = e instanceof Error ? e.message : 'unavailable';
      setError(MESSAGES[code] ?? MESSAGES.unavailable);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { share, busy, error, sharedAt, clearError: () => setError(null) };
}

type Sharer = ReturnType<typeof useShareLocation>;

/**
 * "Share your exact location?" sheet. Says plainly that the pin replaces the
 * address and can't be taken back from this link. `requested` words it as
 * dispatch's request instead.
 */
function ConfirmShare({ place, sharer, disabled, requested, onClose }: {
  place: string; sharer: Sharer; disabled?: boolean; requested?: string | null; onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !sharer.busy) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, sharer.busy]);

  const confirm = async () => { if (await sharer.share()) onClose(); };
  const close = () => { if (!sharer.busy) { sharer.clearError(); onClose(); } };

  return createPortal(
    <div className="fixed inset-0 z-[1250] flex items-end sm:items-center justify-center bg-black/45 animate-[fadeIn_.2s_ease-out]" onClick={close}>
      <div
        role="alertdialog" aria-modal="true" aria-labelledby="share-title" aria-describedby="share-body"
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-nokael-bg p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl animate-[sheetUp_.28s_ease-out]"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <span className="w-11 h-11 rounded-full bg-nokael-accent-light text-nokael-accent flex items-center justify-center shrink-0">
            <MapPin className="w-5 h-5" />
          </span>
          <div className="flex-1 min-w-0">
            {requested && <p className="text-[12px] font-semibold uppercase tracking-wide text-nokael-accent">{orgBrand()} dispatch · {formatClock(requested)}</p>}
            <p id="share-title" className="text-lg font-bold text-nokael-primary leading-snug">
              {requested ? `Please share your exact ${place} location` : 'Share your exact location?'}
            </p>
          </div>
          <button onClick={close} aria-label="Close" className="w-11 h-11 -mr-2 -mt-1 rounded-full flex items-center justify-center text-nokael-text-muted hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div id="share-body" className="space-y-2 text-[14px] text-nokael-text-muted leading-relaxed">
          <p>
            Your phone’s location right now becomes the <b className="text-nokael-primary">{place} point</b>, and the driver navigates straight there.
          </p>
          <p className="rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2 text-[13px]">
            Only do this while you’re standing at the {place}. You can’t undo it from this link. To change it later, contact dispatch.
          </p>
        </div>

        {sharer.error && <p className="text-[13px] text-red-600">{sharer.error}</p>}
        {disabled && <p className="text-[12px] text-nokael-text-muted">Staff preview: sharing is off on this view.</p>}

        <div className="space-y-2">
          <button onClick={confirm} disabled={sharer.busy || disabled} className="pill-primary w-full gap-2 disabled:opacity-60">
            {sharer.busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Crosshair className="w-5 h-5" />}
            {sharer.busy ? 'Finding you…' : 'Yes, share my location'}
          </button>
          <button onClick={close} disabled={sharer.busy} className="pill-outline w-full disabled:opacity-60">
            {requested ? 'Not now' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

interface Props {
  token: string;
  /** "drop-off", "pickup" or "stop": what the person is standing at. */
  place: string;
  hasPin: boolean;
  disabled?: boolean;
  onShared: () => void;
  /** Changes whenever the job does (updated_at): re-checks for a dispatch request. */
  version?: string | null;
  /** DEV mock: pretend dispatch asked at this time. */
  mockRequest?: string | null;
}

export default function ShareLocation({ token, place, hasPin, disabled, onShared, version, mockRequest }: Props) {
  const sharer = useShareLocation(token, onShared, disabled);
  const [confirming, setConfirming] = useState(false);
  const request = useLocationRequest(token, version, mockRequest);
  const { sharedAt, busy, error } = sharer;

  const ask = () => { if (!busy) { sharer.clearError(); setConfirming(true); } };

  const sheet = confirming
    ? <ConfirmShare place={place} sharer={sharer} disabled={disabled} onClose={() => setConfirming(false)} />
    : request.open
      ? <ConfirmShare place={place} sharer={sharer} disabled={disabled} requested={request.at} onClose={request.dismiss} />
      : null;

  if (sharedAt && !request.at) {
    return (
      <p className="text-[13px] text-nokael-text-muted px-1 flex items-center gap-1.5 flex-wrap">
        <CheckCircle2 className="w-4 h-4 text-nokael-success" /> You shared your exact location {formatUAETime(sharedAt)}. The driver navigates there.
        <button onClick={ask} disabled={busy || disabled} className="underline font-medium text-nokael-primary disabled:opacity-60">
          Share again
        </button>
        {error && !confirming && <span className="basis-full text-[12px] text-red-600">{error}</span>}
        {sheet}
      </p>
    );
  }

  if (hasPin && !request.at) {
    return (
      <div className="px-1 space-y-1">
        <button onClick={ask} disabled={busy || disabled}
          className="text-[13px] font-medium text-nokael-primary inline-flex items-center gap-1.5 underline disabled:opacity-60">
          <Crosshair className="w-4 h-4" />
          {`At the ${place} now? Share your exact location`}
        </button>
        {sheet}
      </div>
    );
  }

  return (
    <section className={`nokael-card space-y-2${request.at ? ' ring-2 ring-nokael-accent' : ''}`}>
      {request.at && (
        <p className="text-[13px] font-semibold text-nokael-accent text-center">Dispatch asked for your exact location</p>
      )}
      <button onClick={ask} disabled={busy || disabled} className="nokael-button gap-2 w-full disabled:opacity-60">
        <Crosshair className="w-5 h-5" /> Share my exact location
      </button>
      <p className="text-[12px] text-nokael-text-muted text-center">
        Tap this while you’re at the {place}. The driver comes straight to you, no need to explain the way.
      </p>
      {sheet}
    </section>
  );
}

/**
 * Open dispatch request for this link (get_location_request), re-checked when
 * the job changes. Pops up once per request: "Not now" hides it until dispatch
 * asks again, but the card stays highlighted.
 */
function useLocationRequest(token: string, version?: string | null, mock?: string | null) {
  const [at, setAt] = useState<string | null>(mock ?? null);
  const seenKey = `nokael_pin_request_seen_${token}`;
  const [seen, setSeen] = useState<string | null>(() => store.get(seenKey));

  useEffect(() => {
    if (mock !== undefined && mock !== null) { setAt(mock); return; }
    let gone = false;
    supabase.rpc('get_location_request', { p_token: token }).then(({ data, error }) => {
      if (gone || error) return;
      const res = data as { requested_at?: string } | null;
      setAt(res?.requested_at ?? null);
    });
    return () => { gone = true; };
  }, [token, version, mock]);

  const dismiss = useCallback(() => {
    if (at) { store.set(seenKey, at); setSeen(at); }
  }, [at, seenKey]);

  return { at, open: !!at && seen !== at, dismiss };
}
