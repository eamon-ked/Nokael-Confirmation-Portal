// Before pickup (one-way jobs): the first screen of the same app as the live
// tracking screens, without a map (7 Dec rule: nothing to track yet). The time
// panel sits where the map will be, with the map's round call button in the
// same corner; the sheet below is the live sheet (driver card, one black
// button, the rest behind the drag). When the live map opens, the map takes
// the panel's place and the sheet stays.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'motion/react';
import { Bell, CheckCircle2, ChevronDown, KeyRound, Map as MapIcon, MapPin, Phone, Printer } from 'lucide-react';
import { formatClock, formatUAETime, formatWindow } from '@/src/lib/utils';
import { orgTimeZone } from '@/src/lib/org';
import { money } from '@/src/lib/waiting';
import { shortPlace } from '@/src/lib/place';
import { notePath } from '@/src/lib/deliveryNote';
import type { NoteData } from '@/src/lib/deliveryNoteRender';
import type { TrackPayment } from '@/src/types';
import {
  Card, Collapsible, ContactSheet, DriverRow, NotifyButton, OwnCodeRow, PolicyLine, ReadyButton, SharePin, TripTimeline,
  type ScreenProps,
} from './common';
import { BookerCodes, PaymentCard } from './parts';
import { useDeliveryNote } from './NoteCard';
import { useMode } from './LiveScreen';
import TopBar from './TopBar';
import type { TrackView } from './model';
import type { PhaseInfo } from './phase';

/** This screen: one-way, before the driver reaches pickup, nobody waiting yet. */
export const isBeforePickup = (v: TrackView, p: PhaseInfo) =>
  p.phase === 'booked' && !v.multi && v.isActive && v.stage <= 1 && !v.job.driver_arrived_pickup_at && !v.waitingNow;

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

const dayKey = (d: Date | number) => new Date(d).toLocaleDateString('en-CA', { timeZone: orgTimeZone() });
const dayWord = (iso: string, now: number) => {
  const k = dayKey(new Date(iso));
  if (k === dayKey(now)) return 'today';
  if (k === dayKey(now + 864e5)) return 'tomorrow';
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: orgTimeZone() });
};
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: orgTimeZone() });
/** "1 h 27 min" */
const until = (ms: number) => {
  const min = Math.max(1, Math.round(ms / 60_000));
  if (min >= 1440) { const days = Math.round(min / 1440); return `${days} day${days === 1 ? '' : 's'}`; }
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
};

/**
 * Countdown to the moment the client starts seeing the driver's location
 * (tracking_opens_at), and a bar from Booked to that moment. The bar's length
 * is the share of booking → tracking start that has passed; it ends there
 * because that is when this screen turns into the live screen.
 */
function TrackingCountdown({ v, opensAt, onOpen, compact }: { v: TrackView; opensAt: string; onOpen: () => void; compact: boolean }) {
  const now = useNow(1000);
  const { job } = v;
  const end = new Date(opensAt).getTime();
  const start = new Date(job.created_at).getTime();
  const left = Math.max(0, end - now);
  const done = end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : 1;
  // Ask for fresh data when the time comes: the driver's location only arrives then.
  const fired = useRef(false);
  useEffect(() => { if (left === 0 && !fired.current) { fired.current = true; onOpen(); } }, [left, onOpen]);
  // The bar grows from empty on first show, then follows the clock.
  const [shown, setShown] = useState(0);
  useEffect(() => { const id = requestAnimationFrame(() => setShown(done)); return () => cancelAnimationFrame(id); }, [done]);

  const h = Math.floor(left / 3_600_000), m = Math.floor(left % 3_600_000 / 60_000), sec = Math.floor(left % 60_000 / 1000);
  const at = formatClock(opensAt);

  if (compact) {
    return <p className="text-[15px] text-nokael-text-muted mt-1 tabular-nums">See your driver in {h ? `${h} h ` : ''}{m} min</p>;
  }
  const unit = 'text-[14px] font-normal text-nokael-text-muted ml-0.5 mr-2.5 tracking-normal';
  return (
    <div className="mt-6">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-nokael-text-muted">See where your driver is in</p>
      <p className="mt-1.5 text-[44px] leading-none font-light tracking-[-0.02em] text-nokael-primary tabular-nums" role="timer" aria-label={`See where your driver is from ${at}`}>
        {h > 0 && <>{h}<span className={unit}>h</span></>}
        {h > 0 ? String(m).padStart(2, '0') : m}<span className={unit}>m</span>
        {String(sec).padStart(2, '0')}<span className={unit}>s</span>
      </p>

      <div className="relative mt-6 h-[60px]" aria-hidden>
        <span className="absolute left-0 top-0 z-[2] w-6 h-6 rounded-full bg-nokael-success text-white flex items-center justify-center">
          <CheckCircle2 className="w-4 h-4" />
        </span>
        <span className="absolute left-3 right-3 top-[10px] h-1 rounded-full bg-slate-200 overflow-hidden">
          <span className="track-fill block h-full rounded-full" style={{ width: `${shown * 100}%` }} />
        </span>
        <span className="absolute right-0 top-0 z-[2] w-6 h-6 rounded-full bg-white border-2 border-nokael-accent flex items-center justify-center">
          <span className="track-next-dot w-2 h-2 rounded-full bg-nokael-accent" />
        </span>
        <span className="absolute left-0 top-8 text-[12px] leading-tight">
          <b className="block font-semibold text-nokael-primary">Booked</b>
          <span className="text-nokael-text-muted">{job.driver_id ? 'Driver assigned' : 'Assigning driver'}</span>
        </span>
        <span className="absolute right-0 top-8 text-[12px] leading-tight text-right">
          <b className="block font-semibold text-nokael-primary">Driver's location</b>
          <span className="text-nokael-text-muted tabular-nums">from {at}</span>
        </span>
      </div>
    </div>
  );
}

/** In place of the map: what happens when, and where. */
function TimePanel({ v, compact, onOpen }: { v: TrackView; compact: boolean; onOpen: () => void }) {
  const now = useNow();
  const { job } = v;
  const pickupStart = job.pickup_window_start ?? job.scheduled_pickup_at ?? null;
  // The recipient sees their delivery window; without one, the pickup window (it is the only time there is).
  const recipient = v.party === 'recipient' && !!(job.delivery_window_start || job.delivery_window_end);
  const w = recipient
    ? { start: job.delivery_window_start ?? null, end: job.delivery_window_end ?? null }
    : { start: pickupStart, end: job.pickup_window_end ?? null };
  const first = w.start ?? w.end;

  const eyebrow = recipient
    ? first ? `Delivery ${dayWord(first, now)}` : 'Delivery'
    : 'Scheduled to pick up at';
  // Pickup: the day only when it isn't today ("Thu 10 Dec, 2:00–3:00 pm"), since the label no longer says it.
  const today = !!first && dayWord(first, now) === 'today';
  const big = first
    ? w.start && w.end
      ? (recipient || today ? formatWindow(w.start, w.end).replace(/^[A-Za-z]{3} \d+ [A-Za-z]{3}, /, '') : formatWindow(w.start, w.end))
      : recipient ? `${w.start ? 'From' : 'By'} ${time(first)}` : `${today ? '' : `${dayWord(first, now)}, `}${w.start ? '' : 'by '}${time(first)}`
    : v.title;
  const startMs = first ? new Date(first).getTime() : null;
  const endMs = w.end ? new Date(w.end).getTime() : null;
  const sub = startMs == null ? v.sub
    : now < startMs ? `Starts in ${until(startMs - now)}`
    : endMs && now < endMs ? `Window open, until ${time(w.end!)}`
    : 'Dispatch will keep you updated';

  // Counting down while tracking hasn't opened; after that (no GPS yet) the old line.
  const counting = !v.live && !!job.tracking_opens_at && new Date(job.tracking_opens_at).getTime() > now - 60_000;
  const pill = !job.driver_id
    ? pickupStart ? `Driver assigned before ${time(pickupStart)}` : 'Driver being assigned'
    : v.live ? `${v.driverFirst ? `${v.driverFirst}'s` : 'Your driver’s'} location appears here once the drive starts`
    : job.tracking_opens_at ? `See where your driver is from ${formatClock(job.tracking_opens_at)}` : null;

  return (
    <div className="relative h-full">
      <div className="px-5 pt-5 pr-16">
        <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-nokael-text-muted">{eyebrow}</p>
        <h1 className={`${compact ? 'text-[26px]' : 'text-[34px]'} font-bold tracking-[-0.02em] text-nokael-primary leading-[1.1] mt-1 tabular-nums`}>{big}</h1>
        {counting
          ? <TrackingCountdown v={v} opensAt={job.tracking_opens_at!} onOpen={onOpen} compact={compact} />
          : <p className="text-[15px] text-nokael-text-muted mt-1">{sub}</p>}
        {!compact && (
          <>
            <ol className="mt-5 space-y-3" aria-label="Route">
              <li className="flex items-center gap-3 text-[15px] text-nokael-primary">
                <span className="w-6 h-6 rounded-full bg-nokael-primary text-white text-[11px] font-bold flex items-center justify-center shrink-0">A</span>
                <span className="min-w-0 truncate">{shortPlace(job.pickup_location, job.pickup_emirate)}</span>
              </li>
              <li className="flex items-center gap-3 text-[15px] text-nokael-primary">
                <span className="w-6 h-6 rounded-full bg-white border border-slate-300 text-nokael-text-muted text-[11px] font-bold flex items-center justify-center shrink-0">B</span>
                <span className="min-w-0 truncate">{shortPlace(job.delivery_location, job.delivery_emirate)}</span>
              </li>
            </ol>
            {!counting && pill && (
              <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-white border border-nokael-border px-3 py-1.5 text-[13px] text-nokael-text-muted">
                <MapIcon className="w-4 h-4 shrink-0" /> {pill}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The sheet's head: driver card, then at most one black button and one outline button. */
function SheetHead({ v, d, token, note }: ScreenProps & { note: NoteData | null }) {
  const { job, party } = v;
  const qs = new URLSearchParams(window.location.search).has('mock') ? '?mock=1' : '';
  const notePending = !!note && !note.printed_at;
  const senderNotReady = party === 'sender' && !job.sender_ready_at;
  const pickupStart = job.pickup_window_start ?? job.scheduled_pickup_at;
  return (
    <div className="space-y-3">
      <Card>
        {job.driver_id ? <DriverRow v={v} /> : (
          <p className="text-[14px] text-nokael-text-muted">
            Your driver is assigned {pickupStart ? `before ${time(pickupStart)}` : 'shortly'}. Their name and car appear here.
          </p>
        )}
      </Card>
      {notePending && (
        <Link to={`${notePath(token)}${qs}`} className="pill-primary"><Printer className="w-5 h-5" /> Print delivery note</Link>
      )}
      {senderNotReady && <ReadyButton v={v} d={d} quiet={notePending} noHint />}
      {!notePending && !senderNotReady && d.push.state === 'off' && (
        <button onClick={d.push.turnOn} disabled={d.push.busy} className="pill-primary disabled:opacity-60">
          <Bell className="w-5 h-5" /> Notify me at each step
        </button>
      )}
    </div>
  );
}

/** Behind the drag: codes, note, exact location, waiting terms, payment, trip details. */
function SheetBody({ v, d, token, note, notifyInHead }: ScreenProps & { note: NoteData | null; notifyInHead: boolean }) {
  const { job, party } = v;
  const qs = new URLSearchParams(window.location.search).has('mock') ? '?mock=1' : '';
  return (
    <>
      {party === 'sender' && v.showOtpCard && <OwnCodeRow v={v} d={d} />}
      {party === 'recipient' && v.showOtpCard && (
        <Collapsible title="Your delivery code" icon={<KeyRound className="w-4 h-4 text-nokael-accent" />}>
          <p className="text-[13px] text-nokael-text-muted">It also comes up on this screen when the driver is close to you.</p>
          <OwnCodeRow v={v} d={d} amber bare />
        </Collapsible>
      )}
      {party === 'booker' && <BookerCodes job={job} stage={v.stage} copied={d.copied} onCopy={d.copy} collapsible activeKey={null} />}
      {note?.printed_at && (
        <p className="text-[13px] text-nokael-text-muted flex items-center gap-1.5 flex-wrap px-1">
          <CheckCircle2 className="w-4 h-4 text-nokael-success" /> Delivery note printed {formatUAETime(note.printed_at)}.
          <Link to={`${notePath(token)}${qs}`} className="underline font-medium text-nokael-primary">Print again</Link>
          {note.editable && <Link to={`${notePath(token)}${qs ? `${qs}&` : '?'}edit=1`} className="underline font-medium text-nokael-primary">Edit list</Link>}
        </p>
      )}
      <SharePin v={v} d={d} token={token} />
      <PolicyLine v={v} />
      {!notifyInHead && <NotifyButton v={v} d={d} />}
      {party === 'booker' && job.payment && <PaymentLine payment={job.payment} jobRef={job.job_ref} />}
      <Collapsible title="Trip details" icon={<MapPin className="w-4 h-4 text-nokael-accent" />}>
        <TripTimeline v={v} />
      </Collapsible>
      <TopBar v={v} d={d} hideLive />
    </>
  );
}

/** Booker: "Paid · AED 350 · INV-…" as one line; tap for the payment card. */
function PaymentLine({ payment, jobRef }: { payment: TrackPayment; jobRef: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <PaymentCard payment={payment} jobRef={jobRef} />;
  const state = payment.status === 'paid' ? 'Paid' : payment.status === 'unbilled' ? 'Invoice to follow' : payment.status === 'overdue' ? 'Overdue' : 'Payment due';
  const amount = payment.amount != null ? money(Number(payment.amount), payment.currency) : null;
  return (
    <button type="button" onClick={() => setOpen(true)}
      className="w-full flex items-center justify-between gap-3 rounded-2xl border border-nokael-border bg-white px-4 min-h-[52px] text-left text-[14px]">
      <span className="min-w-0 truncate text-nokael-text-muted">
        <span className={`font-semibold ${payment.status === 'paid' ? 'text-nokael-success' : payment.status === 'overdue' ? 'text-red-700' : 'text-nokael-primary'}`}>{state}</span>
        {[amount, payment.invoice_number].filter(Boolean).map(x => ` · ${x}`).join('')}
      </span>
      <ChevronDown className="w-5 h-5 shrink-0 text-nokael-text-muted" />
    </button>
  );
}

export default function BeforeScreen({ v, d, token }: ScreenProps) {
  const mode = useMode();
  const reduce = useReducedMotion();
  const note = useDeliveryNote(v, token);
  const [contactOpen, setContactOpen] = useState(false);
  const notifyInHead = !(note && !note.printed_at) && !(v.party === 'sender' && !v.job.sender_ready_at) && d.push.state === 'off';

  // Only the sheet scrolls, as on the live screen.
  useEffect(() => {
    document.documentElement.classList.add('track-locked');
    return () => document.documentElement.classList.remove('track-locked');
  }, []);

  const areaRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [areaH, setAreaH] = useState(0);
  const [headH, setHeadH] = useState(0);
  useLayoutEffect(() => {
    const on = () => { setAreaH(areaRef.current?.clientHeight ?? 0); setHeadH(headRef.current?.offsetHeight ?? 0); };
    on();
    const ro = new ResizeObserver(on);
    [areaRef.current, headRef.current].forEach(el => el && ro.observe(el));
    return () => ro.disconnect();
  }, [mode]);

  // Phone: the sheet rests at the height of its head (driver card + buttons)
  // and pulls up to 82 %; it snaps to the nearer of the two on release.
  const vertical = mode === 'portrait' || mode === 'small';
  const rest = Math.min(Math.round(areaH * 0.62), headH + 8);
  const up = Math.max(rest, Math.round(areaH * 0.82));
  const [open, setOpen] = useState(false);
  const [dragH, setDragH] = useState<number | null>(null);
  const g = useRef<{ y: number; h: number; moved: boolean } | null>(null);
  const sheetH = dragH ?? (open ? up : rest);
  const transition = reduce || dragH != null ? { duration: 0 } : { type: 'tween' as const, duration: 0.4, ease: [0.32, 0.72, 0, 1] as const };

  const sheetBox = vertical
    ? { top: `${areaH - sheetH}px`, left: '0%', width: '100%', height: `${sheetH}px` }
    : mode === 'landscape'
      ? { top: '0px', left: '50%', width: '50%', height: '100%' }
      : { top: '16px', left: '16px', width: '420px', height: 'calc(100% - 32px)' };
  const panelStyle: React.CSSProperties = vertical
    ? { top: 0, left: 0, right: 0, height: Math.max(0, areaH - sheetH + 24) }
    : mode === 'landscape' ? { top: 0, left: 0, width: '50%', bottom: 0 } : { top: 0, left: 452, right: 0, bottom: 0 };
  const shape = mode === 'wide' ? 'rounded-3xl shadow-2xl'
    : mode === 'landscape' ? 'shadow-[-8px_0_30px_rgba(15,23,42,0.08)]'
    : 'rounded-t-3xl shadow-[0_-8px_30px_rgba(15,23,42,0.08)]';
  const panelCompact = vertical && open && dragH == null;
  const bodyHidden = vertical && !open && dragH == null;

  return (
    <div ref={areaRef} className="relative flex-1 min-h-0 overflow-hidden bg-slate-100">
      <div className={`absolute ${mode === 'wide' ? 'flex items-center' : ''}`} style={panelStyle}>
        <div className={mode === 'wide' ? 'w-full max-w-[560px] h-[60%]' : 'h-full'}>
          <TimePanel v={v} compact={panelCompact} onOpen={d.refetch} />
        </div>
      </div>

      {/* The map's round call button, in the map's corner. */}
      <button
        type="button"
        onClick={() => setContactOpen(true)}
        aria-label="Call or message dispatch"
        className="absolute top-3 z-[5] w-11 h-11 rounded-full bg-nokael-primary text-white shadow-md flex items-center justify-center active:scale-95"
        style={mode === 'landscape' ? { right: 'calc(50% + 12px)' } : { right: 12 }}
      >
        <Phone className="w-5 h-5" />
      </button>

      <motion.div className={`absolute z-10 overflow-hidden bg-nokael-bg ${shape}`} initial={false} animate={sheetBox} transition={transition}>
        <div className="h-full flex flex-col">
          <div
            ref={headRef}
            className={`shrink-0 px-4 ${vertical ? 'pt-2 touch-none select-none' : 'pt-4'} ${bodyHidden ? 'pb-[max(12px,env(safe-area-inset-bottom))]' : 'pb-3'}`}
            {...(vertical ? {
              onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
                if ((e.target as HTMLElement).closest('a,button')) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                g.current = { y: e.clientY, h: sheetH, moved: false };
              },
              onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => {
                const s = g.current;
                if (!s) return;
                const dy = e.clientY - s.y;
                if (!s.moved && Math.abs(dy) < 5) return; // a tap, not a drag (yet)
                s.moved = true;
                setDragH(Math.round(Math.min(up, Math.max(rest, s.h - dy))));
              },
              onPointerUp: () => {
                const s = g.current;
                if (s?.moved && dragH != null) setOpen(dragH > (rest + up) / 2);
                g.current = null;
                setDragH(null);
              },
              onPointerCancel: () => { g.current = null; setDragH(null); },
            } : {})}
          >
            {vertical && (
              <button type="button" aria-label={open ? 'Show less' : 'Show more'} aria-expanded={open}
                onClick={() => setOpen(o => !o)} className="block mx-auto -mt-1 mb-2 py-1.5 px-6">
                <span className="block w-12 h-1.5 rounded-full bg-slate-400" />
              </button>
            )}
            <SheetHead v={v} d={d} token={token} note={note} />
          </div>
          <div className={`track-sheet-scroll flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 space-y-4 ${bodyHidden ? 'invisible' : ''}`}>
            <SheetBody v={v} d={d} token={token} note={note} notifyInHead={notifyInHead} />
          </div>
        </div>
      </motion.div>
      {contactOpen && <ContactSheet v={v} onClose={() => setContactOpen(false)} />}
    </div>
  );
}
