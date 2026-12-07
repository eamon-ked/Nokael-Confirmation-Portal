// The live screens. En route: the map on top, the sheet below with distance,
// minutes and arrival. Near or at the viewer's point: the map slides to the
// bottom and the handover code takes the top. One component for both, so the
// map is never remounted and the route is never looked up again for the swap.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, KeyRound, MapPin, Package } from 'lucide-react';
import { useLiveRoute, type LatLng, type LiveRoute } from '@/src/lib/route';
import { orgTimeZone } from '@/src/lib/org';
import { windowFit } from '@/src/lib/utils';
import CustodyTimeline from '../CustodyTimeline';
import {
  CallButtons, Card, CodeCard, CodeUsedNote, Collapsible, DriverRow, NotifyButton, OwnCodeRow, PolicyLine,
  QuotedNote, ReadyButton, SharePin, TripTimeline, type ScreenProps,
} from './common';
import { BookerCodes, PaymentCard, WaitTimer } from './parts';
import StepTracker from './StepTracker';
import TopBar from './TopBar';
import type { PhaseInfo } from './phase';
import { timeAgo } from './helpers';

const DriverMap = lazy(() => import('../DriverMap'));

type Mode = 'portrait' | 'small' | 'landscape' | 'wide';
type Box = { top: string; left: string; width: string; height: string };

function modeOf(): Mode {
  const w = window.innerWidth, h = window.innerHeight;
  if (h < 500 && w > h) return 'landscape';
  if (w >= 768) return 'wide';
  return w <= 359 ? 'small' : 'portrait';
}

function useMode(): Mode {
  const [mode, setMode] = useState<Mode>(modeOf);
  useEffect(() => {
    const on = () => setMode(modeOf());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); };
  }, []);
  return mode;
}

const full: Box = { top: '0%', left: '0%', width: '100%', height: '100%' };
/** Where the map and the sheet sit, per layout and screen. Percentages of the area under the header. */
const LAYOUT: Record<Mode, Record<'en' | 'at', { map: Box; sheet: Box }>> = {
  portrait: {
    en: { map: { top: '0%', left: '0%', width: '100%', height: '60%' }, sheet: { top: '57%', left: '0%', width: '100%', height: '43%' } },
    at: { map: { top: '64%', left: '0%', width: '100%', height: '36%' }, sheet: { top: '0%', left: '0%', width: '100%', height: '67%' } },
  },
  small: {
    en: { map: { top: '0%', left: '0%', width: '100%', height: '54%' }, sheet: { top: '51%', left: '0%', width: '100%', height: '49%' } },
    at: { map: { top: '68%', left: '0%', width: '100%', height: '32%' }, sheet: { top: '0%', left: '0%', width: '100%', height: '71%' } },
  },
  landscape: {
    en: { map: { top: '0%', left: '0%', width: '55%', height: '100%' }, sheet: { top: '0%', left: '55%', width: '45%', height: '100%' } },
    at: { map: { top: '0%', left: '50%', width: '50%', height: '100%' }, sheet: { top: '0%', left: '0%', width: '50%', height: '100%' } },
  },
  wide: {
    en: { map: full, sheet: { top: '16px', left: '16px', width: '420px', height: 'calc(100% - 32px)' } },
    at: { map: full, sheet: { top: '16px', left: '16px', width: '480px', height: 'calc(100% - 32px)' } },
  },
};

const clock = (d: Date) => d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: orgTimeZone() });
const km = (m: number) => (m < 10000 ? (m / 1000).toFixed(1) : String(Math.round(m / 1000)));

export default function LiveScreen({ v, d, token, p, fakeRoute }: ScreenProps & { p: PhaseInfo; fakeRoute?: LiveRoute | null }) {
  const { job } = v;
  const driverPos: LatLng | null = v.hasDriverPos ? [job.driver_lat!, job.driver_lng!] : null;
  const realRoute = useLiveRoute(fakeRoute ? null : job, driverPos, job.driver_updated_at);
  const route = fakeRoute ?? realRoute;
  const atPoint = p.phase === 'at_point';
  const mode = useMode();
  const reduce = useReducedMotion();
  const showMap = !!driverPos || !!p.target;

  // Only the sheet scrolls: no pull-to-refresh, rubber-banding or dragging the page with the map.
  useEffect(() => {
    document.documentElement.classList.add('track-locked');
    return () => document.documentElement.classList.remove('track-locked');
  }, []);

  // A short buzz when the code screen comes up while the client is watching
  // (not when the page opens on it). Browsers only allow it after a tap on the page.
  const buzzed = useRef(new Set<string>());
  const firstRender = useRef(true);
  useEffect(() => {
    const first = firstRender.current;
    firstRender.current = false;
    if (!atPoint || !p.key || buzzed.current.has(p.key)) return;
    buzzed.current.add(p.key);
    const activated = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive ?? true;
    if (!first && activated && !d.staffView && !reduce) navigator.vibrate?.(150);
  }, [atPoint, p.key, d.staffView, reduce]);

  const sheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => { sheetRef.current?.scrollTo({ top: 0 }); }, [atPoint]);

  // A change of layout (rotation, resize) jumps; only the screen swap slides.
  const lastMode = useRef(mode);
  const modeChanged = lastMode.current !== mode;
  useEffect(() => { lastMode.current = mode; }, [mode]);
  const transition = reduce || modeChanged ? { duration: 0 } : { type: 'tween' as const, duration: 0.45, ease: [0.32, 0.72, 0, 1] as const };

  const box = LAYOUT[mode][atPoint ? 'at' : 'en'];
  const sheetBox = showMap ? box.sheet : mode === 'wide' ? box.sheet : full;
  const shape = mode === 'wide' ? 'rounded-3xl shadow-2xl'
    : mode === 'landscape' ? 'shadow-[-8px_0_30px_rgba(15,23,42,0.08)]'
    : !showMap ? ''
    : atPoint ? 'rounded-b-3xl shadow-[0_8px_30px_rgba(15,23,42,0.12)]' : 'rounded-t-3xl shadow-[0_-8px_30px_rgba(15,23,42,0.08)]';
  const handle = showMap && !atPoint && (mode === 'portrait' || mode === 'small');

  return (
    <div className="relative flex-1 min-h-0 overflow-hidden bg-slate-100">
      {showMap && (
        <motion.div className="absolute z-0" initial={false} animate={box.map} transition={transition}>
          <Suspense fallback={<div className="w-full h-full bg-slate-100 animate-pulse" />}>
            <DriverMap job={job} route={route} target={p.target} padLeft={mode === 'wide' ? (atPoint ? 496 : 436) : 0} />
          </Suspense>
        </motion.div>
      )}
      <motion.div className={`absolute z-10 bg-nokael-bg overflow-hidden ${shape}`} initial={false} animate={sheetBox} transition={transition}>
        <div ref={sheetRef} className="track-sheet-scroll h-full overflow-y-auto overscroll-contain px-4 pt-2 space-y-4">
          {handle && <div className="mx-auto w-10 h-1 rounded-full bg-slate-300" aria-hidden />}
          {atPoint ? <AtPointSheet v={v} d={d} token={token} p={p} route={route} /> : <EnrouteSheet v={v} d={d} token={token} p={p} route={route} />}
          <Collapsible title="Trip details" icon={<MapPin className="w-4 h-4 text-nokael-accent" />}>
            <TripTimeline v={v} />
            {!v.multi && v.party === 'recipient' && v.showOtpCard && !atPoint && <OwnCodeRow v={v} d={d} amber bare />}
            <CustodyTimeline job={job} compact />
          </Collapsible>
          <TopBar v={v} d={d} hideLive />
        </div>
      </motion.div>
    </div>
  );
}

type SheetProps = ScreenProps & { p: PhaseInfo; route: LiveRoute };

function Title({ title, sub, live }: { title: string; sub: string; live?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3 pt-1">
      <div className="min-w-0">
        <h1 className="text-[24px] font-bold tracking-[-0.02em] text-nokael-primary leading-tight">{title}</h1>
        {sub && <p className="text-[14px] text-nokael-text-muted mt-0.5">{sub}</p>}
      </div>
      {live && (
        <span className="mt-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-nokael-success bg-nokael-success/10 px-2.5 py-1 rounded-full shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-nokael-success animate-pulse" /> Live
        </span>
      )}
    </div>
  );
}

function EnrouteSheet({ v, d, token, p, route }: SheetProps) {
  const { job } = v;
  const recipientEarly = !v.multi && v.party === 'recipient';
  return (
    <>
      <Title title={v.title} sub={v.sub} live={v.isActive && v.live} />
      {v.waitingNow
        ? <WaitTimer wait={v.waitingNow} readyHint={v.waitingNow.leg === 'pickup' && v.party === 'sender' && !job.sender_ready_at} />
        : <StatStrip v={v} p={p} route={route} />}
      <StepTracker v={v} p={p} />
      <Card className="space-y-4">
        <DriverRow v={v} />
        <CallButtons v={v} />
      </Card>
      <CodeUsedNote v={v} />
      <ReadyButton v={v} d={d} />
      {v.showOtpCard && !recipientEarly && <OwnCodeRow v={v} d={d} />}
      {v.showOtpCard && recipientEarly && (
        <p className="flex items-start gap-2 text-[13px] text-nokael-text-muted">
          <KeyRound className="w-4 h-4 mt-0.5 shrink-0 text-nokael-accent" />
          Your delivery code appears here when the driver is close to you.
        </p>
      )}
      {v.party === 'booker' && v.isActive && <BookerCodes job={job} stage={v.stage} copied={d.copied} onCopy={d.copy} collapsible />}
      {v.party === 'booker' && job.payment && <PaymentCard payment={job.payment} jobRef={job.job_ref} />}
      <SharePin v={v} d={d} token={token} />
      <PolicyLine v={v} />
      <NotifyButton v={v} d={d} />
    </>
  );
}

function AtPointSheet({ v, d, p, route }: SheetProps) {
  const { job } = v;
  const title = p.arrived
    ? 'Driver is here'
    : route.minutes != null && !v.locationStale ? `Driver is ${route.minutes} min away` : 'Driver is nearby';
  const sub = p.arrived ? 'Give this code at handover.' : 'Get your code ready.';
  const activeKey = p.leg === 'drop' ? 'delivery' : p.key;
  const note = v.multi ? v.stops.find(s => s.id === p.stopId)?.item_note : null;
  return (
    <>
      <Title title={title} sub={v.party === 'booker' ? (p.arrived ? 'Give the code below at handover.' : 'The code below will be needed.') : sub} />
      {v.party === 'booker'
        ? <BookerCodes job={job} stage={v.stage} copied={d.copied} onCopy={d.copy} activeKey={activeKey} />
        : <CodeCard v={v} d={d} />}
      {v.waitingNow && <WaitTimer wait={v.waitingNow} readyHint={v.waitingNow.leg === 'pickup' && v.party === 'sender' && !job.sender_ready_at} />}
      <ReadyButton v={v} d={d} />
      <QuotedNote text={note || (job.item_type ? `${job.item_type} · ${job.urgency}` : null)} />
      <Card className="space-y-4">
        <DriverRow v={v} />
        <CallButtons v={v} />
      </Card>
      <StepTracker v={v} p={p} />
      {v.party === 'booker' && job.payment && <PaymentCard payment={job.payment} jobRef={job.job_ref} />}
      <NotifyButton v={v} d={d} />
    </>
  );
}

/** distance · minutes · arrival, with a progress arrow, on-time / late, and a weak-signal fallback. */
function StatStrip({ v, p, route }: { v: TrackView2; p: PhaseInfo; route: LiveRoute }) {
  const { job } = v;
  const [gaveUp, setGaveUp] = useState(false);
  const waiting = route.minutes == null && !route.stop?.arrived;
  useEffect(() => {
    setGaveUp(false);
    if (!waiting) return;
    const t = setTimeout(() => setGaveUp(true), 10000);
    return () => clearTimeout(t);
  }, [waiting, p.key]);

  if (route.stop?.arrived || p.arrived) {
    return (
      <div className="rounded-2xl bg-white border border-nokael-border px-4 py-3 flex items-center gap-2 text-[15px] font-semibold text-nokael-primary">
        <CheckCircle2 className="w-5 h-5 text-nokael-success" /> The driver is there now.
      </div>
    );
  }

  const stale = v.locationStale;
  const known = !stale && route.minutes != null && route.arriveAt;
  const win = v.multi
    ? v.curStop ? [v.curStop.window_start, v.curStop.window_end] : [null, null]
    : v.collected ? [job.delivery_window_start, job.delivery_window_end] : [job.pickup_window_start, job.pickup_window_end];
  const fit = known ? windowFit(route.arriveAt!, win[0], win[1]) : null;
  const progress = known && route.remainingM != null && route.legTotalM
    ? Math.min(1, Math.max(0, 1 - route.remainingM / route.legTotalM)) : null;
  const where = v.multi && route.stop?.seq ? `At stop ${route.stop.seq}` : p.leg === 'drop' || route.stop?.kind === 'delivery' ? 'Arrival' : 'At pickup';
  const dash = !known && (stale || gaveUp || !waiting);

  return (
    <div className="rounded-2xl bg-white border border-nokael-border px-4 pt-3 pb-3 space-y-3">
      <div className="stat-strip">
        <div><p className={known ? '' : 'text-slate-300'}>{known && route.remainingM != null ? km(route.remainingM) : '—'}<small> km</small></p><span>Distance</span></div>
        <div><p className={known ? '' : 'text-slate-300'}>{known ? route.minutes : '—'}<small> min</small></p><span>Time</span></div>
        <div><p className={known ? '' : 'text-slate-300'}>{known ? clock(route.arriveAt!) : '—'}</p><span>{where}</span></div>
      </div>
      <div className="relative h-1 rounded-full bg-slate-200" aria-hidden>
        <div className="absolute inset-y-0 left-0 rounded-full bg-nokael-accent transition-[width] duration-700" style={{ width: `${(progress ?? 0) * 100}%` }} />
        <Package className="absolute -top-2 w-5 h-5 p-0.5 rounded-full bg-white text-nokael-accent transition-[left] duration-700" style={{ left: `calc(${(progress ?? 0) * 100}% - 10px)` }} />
      </div>
      <p className={`text-[12px] ${stale ? 'text-amber-600' : 'text-nokael-text-muted'}`}>
        {stale
          ? `Last location ${job.driver_updated_at ? timeAgo(job.driver_updated_at) : 'unknown'}, signal may be weak.`
          : known
            ? <>
                {fit && <b className={fit.late ? 'text-amber-600' : 'text-nokael-success'}>{fit.late ? `About ${fit.minutes} min late` : 'On time'} · </b>}
                Location updated {timeAgo(job.driver_updated_at)}
              </>
            : dash ? 'Route not available right now. The map shows where the driver is.' : 'Working out the route…'}
      </p>
    </div>
  );
}

type TrackView2 = ScreenProps['v'];
