// The live screens. En route: the map on top, the sheet below with distance,
// minutes and arrival. Near or at the viewer's point: the map slides to the
// bottom and the handover code takes the top. One component for both, so the
// map is never remounted and the route is never looked up again for the swap.
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { CheckCircle2, KeyRound, MapPin, Phone } from 'lucide-react';
import { useLiveRoute, type LatLng, type LiveRoute } from '@/src/lib/route';
import { orgTimeZone } from '@/src/lib/org';
import { windowFit } from '@/src/lib/utils';
import CustodyTimeline from '../CustodyTimeline';
import {
  CallButtons, Card, CodeUsedNote, Collapsible, ContactSheet, DriverRow, NotifyButton, OwnCodeRow, PolicyLine,
  ReadyButton, SharePin, TripTimeline, WaitingSummary, type ScreenProps,
} from './common';
import { BookerCodes, PaymentCard, WaitTimer } from './parts';
import TopBar from './TopBar';
import AtPointPanel from './AtPointPanel';
import type { PhaseInfo } from './phase';
import { timeAgo } from './helpers';
import NoteCard from './NoteCard';

const DriverMap = lazy(() => import('../DriverMap'));

export type Mode = 'portrait' | 'small' | 'landscape' | 'wide';
type Box = { top: string; left: string; width: string; height: string };

function modeOf(): Mode {
  const w = window.innerWidth, h = window.innerHeight;
  if (h < 500 && w > h) return 'landscape';
  if (w >= 768) return 'wide';
  return w <= 359 ? 'small' : 'portrait';
}

export function useMode(): Mode {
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

  // Height of the area under the header: the code screen's split is in pixels.
  const areaRef = useRef<HTMLDivElement>(null);
  const [areaH, setAreaH] = useState(0);
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const on = () => setAreaH(el.clientHeight);
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The code panel's full height, and its height with the help lines folded away.
  const panelRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ full: number; compact: number } | null>(null);
  const compactRef = useRef(false);
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!atPoint || !el) return;
    const measure = () => {
      if (compactRef.current) return; // help lines hidden: keep the last full measure
      const helps = [...el.querySelectorAll<HTMLElement>('.at-help')]
        .reduce((n, h) => n + h.offsetHeight + parseFloat(getComputedStyle(h).marginTop || '0'), 0);
      setFit(f => (f && f.full === el.offsetHeight ? f : { full: el.offsetHeight, compact: el.offsetHeight - helps }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [atPoint]);

  // The client can drag the line between code and map: the map grows to see
  // the driver, or shrinks, but never hides the code and never disappears.
  const vertical = mode === 'portrait' || mode === 'small';
  const [split, setSplit] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; h: number } | null>(null);
  useEffect(() => { setSplit(null); }, [p.key]);
  const minMap = Math.round(areaH * 0.28);
  const lo = fit ? fit.compact : 0;
  const hi = fit ? Math.max(lo, Math.min(areaH - minMap, fit.full + Math.round(areaH * 0.15))) : 0;
  const clampH = (h: number) => Math.round(Math.min(hi, Math.max(lo, h)));
  const sheetH = fit ? clampH(split ?? Math.min(fit.full, areaH - minMap)) : 0;
  const compact = !!fit && atPoint && (vertical ? sheetH < fit.full - 1 : mode === 'landscape' && areaH < fit.full);
  compactRef.current = compact;

  // En route the map leads: the sheet can be pulled down to just its header
  // (title and distance / minutes / arrival) or up for the details, and snaps
  // to the nearest of the three on release.
  const headRef = useRef<HTMLDivElement>(null);
  const [headH, setHeadH] = useState(0);
  useLayoutEffect(() => {
    const el = headRef.current;
    if (atPoint || !el) return;
    const on = () => setHeadH(el.offsetHeight);
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, [atPoint]);
  // Pulled all the way down, only the distance / time / arrival strip stays,
  // on frosted glass over a full-height map.
  const stripRef = useRef<HTMLDivElement>(null);
  const safeRef = useRef<HTMLDivElement>(null);
  const [stripH, setStripH] = useState(0);
  useLayoutEffect(() => {
    const el = stripRef.current;
    if (atPoint || !el) return;
    const on = () => setStripH(el.offsetHeight);
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, [atPoint]);
  const safeB = safeRef.current?.offsetHeight ?? 0;
  const [enH, setEnH] = useState<number | 'peek' | null>(null);
  const enDrag = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const peekH = stripH ? stripH + 30 + Math.max(12, safeB) : headH + 6;
  const enStops = [peekH, Math.round(areaH * 0.42), Math.round(areaH * 0.82)];
  const enClamp = (h: number) => Math.round(Math.min(enStops[2], Math.max(enStops[0], h)));
  const enSheetH = enH === 'peek' ? enStops[0] : enClamp(enH ?? enStops[1]);
  const snap = (h: number): number | 'peek' => { const to = enStops.reduce((a, b) => (Math.abs(b - h) < Math.abs(a - h) ? b : a)); return to === enStops[0] ? 'peek' : to; };
  const [contactOpen, setContactOpen] = useState(false);
  const collapsed = !atPoint && vertical && showMap && !dragging && enH === 'peek';

  // A change of layout (rotation, resize) jumps; only the screen swap slides.
  const lastMode = useRef(mode);
  const modeChanged = lastMode.current !== mode;
  useEffect(() => { lastMode.current = mode; }, [mode]);
  const transition = reduce || modeChanged || dragging ? { duration: 0 } : { type: 'tween' as const, duration: 0.45, ease: [0.32, 0.72, 0, 1] as const };

  const px = (n: number) => `${Math.round(n)}px`;
  let box = LAYOUT[mode][atPoint ? 'at' : 'en'];
  if (vertical && areaH > 0) {
    // Same layout in pixels, so the slide and the drag share one unit.
    const pct = (b: Box): Box => ({ ...b, top: px(areaH * parseFloat(b.top) / 100), height: px(areaH * parseFloat(b.height) / 100) });
    box = atPoint && fit
      // The map runs full height behind the glass code panel (8 px margin round the panel).
      ? { sheet: { top: '0px', left: '0%', width: '100%', height: px(sheetH + 8) }, map: { top: '0px', left: '0%', width: '100%', height: px(areaH) } }
      : headH
        ? { sheet: { top: px(areaH - enSheetH), left: '0%', width: '100%', height: px(enSheetH) }, map: { top: '0px', left: '0%', width: '100%', height: px(collapsed ? areaH : areaH - enSheetH + 24) } }
        : { sheet: pct(box.sheet), map: pct(box.map) };
  } else if (mode === 'wide' && atPoint && fit) {
    box = { ...box, sheet: { ...box.sheet, height: px(Math.min(fit.full + 16, areaH - 32)) } };
  }
  const sheetBox = showMap ? box.sheet : mode === 'wide' ? box.sheet : full;
  const shape = mode === 'wide' ? 'rounded-3xl shadow-2xl'
    : mode === 'landscape' ? 'shadow-[-8px_0_30px_rgba(15,23,42,0.08)]'
    : !showMap ? ''
    : atPoint ? 'rounded-b-3xl shadow-[0_8px_30px_rgba(15,23,42,0.12)]' : 'rounded-t-3xl shadow-[0_-8px_30px_rgba(15,23,42,0.08)]';
  const handle = showMap && !atPoint && vertical;
  const dragHandle = showMap && atPoint && vertical && !!fit && hi > lo;
  // On the code screen the panel covers the top of the map: keep the map's
  // buttons and the fitted view below it.
  const insetTop = atPoint && vertical && fit && showMap ? sheetH + 8 : 0;
  // The driver's route (driver's GPS → this point) in the phone's maps app, only
  // for the person who meets the driver at this point.
  const stopSeq = p.stopId ? v.stops.find(s => s.id === p.stopId)?.seq : null;
  const directions = p.hasCode && p.target
    ? { label: `Driver's route to ${stopSeq ? `stop ${stopSeq}` : p.leg === 'pickup' ? 'pickup' : 'drop-off'}`, to: p.target }
    : null;

  return (
    <div ref={areaRef} className="relative flex-1 min-h-0 overflow-hidden bg-slate-100">
      {showMap && (
        <motion.div className="absolute z-0" initial={false} animate={box.map} transition={transition}>
          <Suspense fallback={<div className="w-full h-full bg-slate-100 animate-pulse" />}>
            <DriverMap
              job={job} route={route} target={p.target} padLeft={mode === 'wide' ? (atPoint ? 496 : 436) : 0} insetTop={insetTop}
              directions={directions}
              controls={!atPoint && (
                <button
                  type="button"
                  onClick={() => setContactOpen(true)}
                  aria-label="Call or message the driver or dispatch"
                  className="w-11 h-11 rounded-full bg-nokael-primary text-white shadow-md flex items-center justify-center active:scale-95"
                >
                  <Phone className="w-5 h-5" />
                </button>
              )}
            />
          </Suspense>
        </motion.div>
      )}
      <div ref={safeRef} className="absolute invisible h-[env(safe-area-inset-bottom)] w-px" aria-hidden />
      <motion.div
        className={`absolute z-10 overflow-hidden transition-colors duration-300 ${atPoint
          ? '' // the glass card inside carries the look
          : collapsed ? 'track-liquid rounded-t-3xl' : `bg-nokael-bg ${shape}`}`}
        initial={false} animate={sheetBox} transition={transition}
      >
        {atPoint ? (
          // The code screen never scrolls: it is sized to fit.
          <div className={`h-full ${mode === 'landscape' ? '' : 'px-2 pt-2'} ${mode === 'wide' ? 'pb-2' : ''}`}>
           <div className={`track-liquid relative h-full overflow-hidden ${mode === 'landscape' ? '' : 'rounded-[28px]'}`}>
            <AtPointPanel ref={panelRef} v={v} d={d} token={token} p={p} route={route} compact={compact} />
            {dragHandle && (
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Drag to make the map bigger or smaller"
                tabIndex={0}
                className="absolute bottom-0 inset-x-0 h-7 flex items-center justify-center cursor-row-resize touch-none select-none"
                onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { y: e.clientY, h: sheetH }; setDragging(true); }}
                onPointerMove={e => { if (drag.current) setSplit(clampH(drag.current.h + e.clientY - drag.current.y)); }}
                onPointerUp={() => { drag.current = null; setDragging(false); }}
                onPointerCancel={() => { drag.current = null; setDragging(false); }}
                onKeyDown={e => {
                  if (e.key === 'ArrowUp') { e.preventDefault(); setSplit(clampH(sheetH - 32)); }
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSplit(clampH(sheetH + 32)); }
                }}
              >
                <span className="w-12 h-1.5 rounded-full bg-slate-500/50" />
              </div>
            )}
           </div>
          </div>
        ) : (
          <div className="h-full flex flex-col">
            <div
              ref={headRef}
              className={`shrink-0 px-4 pt-2 space-y-3 ${collapsed ? 'pb-[max(12px,env(safe-area-inset-bottom))]' : 'pb-3'} ${handle ? 'touch-none cursor-grab select-none' : ''}`}
              {...(handle ? {
                onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
                  if ((e.target as HTMLElement).closest('a,button')) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  enDrag.current = { y: e.clientY, h: enSheetH, moved: false };
                },
                onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
                  const g = enDrag.current;
                  if (!g) return;
                  const dy = e.clientY - g.y;
                  if (!g.moved && Math.abs(dy) < 5) return; // a tap, not a drag (yet)
                  if (!g.moved) { g.moved = true; setDragging(true); }
                  setEnH(enClamp(g.h - dy));
                },
                onPointerUp: () => {
                  const g = enDrag.current;
                  // A tap on the pulled-down strip opens the sheet again.
                  if (g) setEnH(g.moved ? snap(enSheetH) : collapsed ? null : enH);
                  enDrag.current = null;
                  setDragging(false);
                },
                onPointerCancel: () => { enDrag.current = null; setDragging(false); },
              } : {})}
            >
              {handle && (
                <button
                  type="button"
                  aria-label={collapsed ? 'Show trip details' : 'Show more map'}
                  onClick={() => setEnH(collapsed ? null : 'peek')}
                  className="block mx-auto -my-1 py-1.5 px-6"
                >
                  <span className="block w-12 h-1.5 rounded-full bg-slate-400" />
                </button>
              )}
              <EnrouteHead v={v} p={p} route={route} glass={collapsed} stripRef={stripRef} />
            </div>
            <div ref={sheetRef} className={`track-sheet-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 space-y-4 ${collapsed ? 'hidden' : ''}`}>
            <EnrouteSheet v={v} d={d} token={token} p={p} route={route} onExpand={vertical && showMap ? () => setEnH(enStops[2]) : undefined} />
            <Collapsible title="Trip details" icon={<MapPin className="w-4 h-4 text-nokael-accent" />}>
              <TripTimeline v={v} />
              {!v.multi && v.party === 'recipient' && v.showOtpCard && <OwnCodeRow v={v} d={d} amber bare />}
              <CustodyTimeline job={job} compact />
            </Collapsible>
            <TopBar v={v} d={d} hideLive />
            </div>
          </div>
        )}
      </motion.div>
      {contactOpen && <ContactSheet v={v} onClose={() => setContactOpen(false)} />}
    </div>
  );
}

type SheetProps = ScreenProps & { p: PhaseInfo; route: LiveRoute; onExpand?: () => void };

function EnrouteHead({ v, p, route, glass, stripRef }: {
  v: TrackView2; p: PhaseInfo; route: LiveRoute; glass: boolean; stripRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { job } = v;
  return (
    <>
      {/* Just the essentials up top (distance · time · ETA) so the driver card fits below. */}
      <div ref={stripRef}>
        {v.waitingNow
          ? <WaitTimer wait={v.waitingNow} readyHint={v.waitingNow.leg === 'pickup' && v.party === 'sender' && !job.sender_ready_at} />
          : <StatStrip v={v} p={p} route={route} glass={glass} />}
      </div>
    </>
  );
}

function EnrouteSheet({ v, d, token, p, onExpand }: SheetProps) {
  const { job } = v;
  const recipientEarly = !v.multi && v.party === 'recipient';
  return (
    <>
      <Card className="space-y-4">
        <DriverRow v={v} onOpen={onExpand} />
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
      <NoteCard v={v} token={token} />
      <WaitingSummary v={v} />
      <SharePin v={v} d={d} token={token} />
      <PolicyLine v={v} />
      <NotifyButton v={v} d={d} />
    </>
  );
}

/** distance · minutes · arrival, with a progress arrow, on-time / late, and a weak-signal fallback. */
function StatStrip({ v, p, route, glass }: { v: TrackView2; p: PhaseInfo; route: LiveRoute; glass?: boolean }) {
  const box = 'px-1';
  const { job } = v;

  if (route.stop?.arrived || p.arrived) {
    return (
      <div className={`${box} py-3 flex items-center gap-2 text-[15px] font-semibold text-nokael-primary`}>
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
  const where = v.multi && route.stop?.seq ? `ETA stop ${route.stop.seq}` : p.leg === 'drop' || route.stop?.kind === 'delivery' ? 'ETA' : 'ETA pickup';

  return (
    <div className={`${box} pt-1 space-y-1`}>
      <div className="stat-strip">
        <div><p className={known ? '' : 'text-slate-300'}>{known && route.remainingM != null ? km(route.remainingM) : '—'}<small> km</small></p><span>Distance</span></div>
        <div><p className={known ? '' : 'text-slate-300'}>{known ? route.minutes : '—'}<small> min</small></p><span>Time</span></div>
        <div>
          <p className={known ? (fit?.late ? 'text-amber-600' : '') : 'text-slate-300'}>{known ? clock(route.arriveAt!) : '—'}</p>
          <span>{where}</span>
        </div>
      </div>
      {stale && (
        <p className="text-[12px] text-amber-600">Last location {job.driver_updated_at ? timeAgo(job.driver_updated_at) : 'unknown'}, signal may be weak.</p>
      )}
    </div>
  );
}

type TrackView2 = ScreenProps['v'];
