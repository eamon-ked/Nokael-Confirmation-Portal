import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertCircle, MessageSquare, Phone, Share2 } from 'lucide-react';
import { LINK_EXPIRY_HOURS } from '@/src/lib/constants';
import { orgBrand, orgDispatchNumber, orgLogoUrl } from '@/src/lib/org';
import type { Job } from '@/src/types';
import AfterDelivery from './AfterDelivery';
import { useTrackJob, type TrackData } from './track/useTrackJob';
import { buildView } from './track/model';
import { trackPhase } from './track/phase';
import { ActionButton, tel, wa, type Party } from './track/helpers';
import { ReviewPopup } from './track/parts';
import TopBar from './track/TopBar';
import StepTracker from './track/StepTracker';
import BookedScreen from './track/BookedScreen';
import LiveScreen from './track/LiveScreen';
import DeliveredScreen, { ClosedScreen } from './track/DeliveredScreen';

/**
 * Client tracking page — /:token/track (sender) or /:token/track?for=recipient.
 * The booker's link (token_client_booker) shows both codes and the payment.
 *
 * Shared by dispatch from the dashboard. Read-only: it never confirms a step,
 * it only shows status, the live driver position, contact buttons, the
 * caller's own handover code, and the COC certificate once delivered.
 * `for` only changes wording — which OTP is visible is decided server-side
 * by which token get_job_by_token was called with.
 *
 * One screen per stage (track/phase.ts): Booked (no map) → en route (big map,
 * sheet below) → near or at the viewer's point (code on top, map slides down)
 * → Delivered. Cancelled / returned have their own screen.
 */

type MockModule = typeof import('./track/mockJobs');

/** DEV ONLY: ?mock=… swaps in a fake job (see track/mockJobs.ts). Production never loads the module. */
function useMock() {
  const [search] = useSearchParams();
  const state = import.meta.env.DEV ? search.get('mock') : null;
  const [mod, setMod] = useState<MockModule | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!import.meta.env.DEV || !state) return;
    import('./track/mockJobs').then(setMod);
  }, [state]);
  useEffect(() => {
    if (!state || search.get('tick') !== '1') return;
    const t = setInterval(() => setTick(n => n + 1), 2000);
    return () => clearInterval(t);
  }, [state, search]);
  if (!state) return null;
  if (!mod) return { loading: true as const };
  const party = (search.get('party') as Party) || 'sender';
  return { loading: false as const, mod, job: mod.makeMock(state as never, party, search.get('wait'), tick), party };
}

function Header({ d, fixed }: { d: TrackData | null; fixed?: boolean }) {
  return (
    <header className={`${fixed ? 'relative' : 'sticky top-0'} z-[1100] shrink-0 bg-nokael-bg/90 backdrop-blur border-b border-nokael-border pt-[env(safe-area-inset-top)]`}>
      <div className="max-w-[560px] mx-auto px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <img src={orgLogoUrl() || '/nokael-logo.jpg'} alt="" className="w-7 h-7 rounded-lg object-cover" />
          <span className="font-extrabold tracking-tight text-nokael-primary truncate">{orgBrand().toUpperCase()}</span>
        </div>
        {d && (
          <button onClick={d.share} className="flex items-center gap-1.5 text-[13px] font-semibold text-nokael-accent px-3 min-h-[44px] rounded-lg hover:bg-nokael-accent-light">
            <Share2 className="w-4 h-4" /> {d.copied === 'link' ? 'Link copied' : 'Share'}
          </button>
        )}
      </div>
    </header>
  );
}

/** The shell, drawn before the data arrives, so nothing jumps when it does. */
function Skeleton() {
  return (
    <div className="min-h-[100dvh]" aria-busy="true" aria-label="Loading your delivery">
      <Header d={null} />
      <main className="max-w-[560px] mx-auto px-4 pt-4 space-y-4 animate-pulse">
        <div className="h-5 w-40 rounded bg-slate-200" />
        <div className="h-9 w-3/4 rounded-lg bg-slate-200" />
        <div className="h-4 w-2/3 rounded bg-slate-200" />
        <div className="grid grid-cols-4 gap-2 pt-2">{[0, 1, 2, 3].map(i => <div key={i} className="h-10 rounded-lg bg-slate-200" />)}</div>
        <div className="h-24 rounded-2xl bg-slate-200" />
        <div className="h-40 rounded-2xl bg-slate-200" />
      </main>
    </div>
  );
}

export default function TrackPage() {
  const { token } = useParams<{ token: string }>();
  const mock = useMock();
  const d = useTrackJob(token, !mock);
  const reduce = useReducedMotion();
  // Once a point reaches the code screen it stays there until its handover.
  const nearLatch = useRef(new Set<string>());

  const job: Job | null = mock && !mock.loading ? mock.job : d.job;
  const party: Party = mock && !mock.loading ? mock.party : d.party;
  const view = job ? buildView(job, mock ? mock.mod?.MOCK_DRIVER ?? null : d.driver, party, mock ? party : d.tokenParty) : null;
  const p = view ? trackPhase(view.job, {
    party, multi: view.multi, curStop: view.curStop, myNextStop: view.myNextStop, otp: view.otp,
    live: view.live, hasDriverPos: view.hasDriverPos, nearLatch: nearLatch.current,
  }) : null;
  const group = !p ? null : p.phase === 'enroute' || p.phase === 'at_point' ? 'live' : p.phase;

  useEffect(() => { if (group) window.scrollTo({ top: 0 }); }, [group]);

  if (mock ? mock.loading : d.loading) return <Skeleton />;

  if (!mock && d.expired && token) {
    return (
      <div className="min-h-[100dvh] pb-[max(2rem,env(safe-area-inset-bottom))]">
        <Header d={null} />
        <main className="max-w-[560px] mx-auto px-4 pt-5 space-y-4">
          <p className="text-[13px] text-nokael-text-muted px-1">
            Staff preview. This link is over {LINK_EXPIRY_HOURS} hours past delivery, so the client lands on their
            re-book screen with this review on top. Nothing here is saved.
          </p>
          <AfterDelivery token={token} staff />
        </main>
      </div>
    );
  }

  if (!view || !p || !token || (!mock && d.error)) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center p-4">
        <div className="nokael-card max-w-md w-full text-center space-y-4 py-10">
          <AlertCircle className="w-10 h-10 text-amber-500 mx-auto" />
          <p className="text-nokael-text-main">{d.error}</p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <ActionButton href={tel(orgDispatchNumber())} icon={Phone} label="Call dispatch" />
            <ActionButton href={wa(orgDispatchNumber(), `Hi ${orgBrand()}, my tracking link is not working.`)} icon={MessageSquare} label="WhatsApp" />
          </div>
        </div>
      </div>
    );
  }

  const isLive = group === 'live';
  // Test mode uses the real road route when there is a Mapbox key; a straight stand-in only without one.
  const fake = mock && !mock.loading && isLive && !import.meta.env.VITE_MAPBOX_TOKEN ? mock.mod.fakeRoute(view.job, p.target) : null;
  const props = { v: view, d, token };

  return (
    <div className={isLive ? 'track-viewport flex flex-col overflow-hidden' : 'min-h-[100dvh] pb-[max(2rem,env(safe-area-inset-bottom))]'}>
      <Header d={d} fixed={isLive} />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={group}
          className={isLive ? 'flex-1 min-h-0 flex flex-col' : ''}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.2 }}
        >
          {isLive ? (
            <LiveScreen {...props} p={p} fakeRoute={fake} />
          ) : (
            <main className="max-w-[560px] mx-auto px-4 pt-3 space-y-4">
              <TopBar v={view} d={d} />
              {p.phase !== 'closed' && <StepTracker v={view} p={p} />}
              {p.phase === 'booked' && <BookedScreen {...props} p={p} />}
              {p.phase === 'delivered' && <DeliveredScreen {...props} />}
              {p.phase === 'closed' && <ClosedScreen {...props} />}
            </main>
          )}
        </motion.div>
      </AnimatePresence>

      {d.review.open && <ReviewPopup token={token} staff={d.staffView} onClose={d.review.close} />}
    </div>
  );
}
