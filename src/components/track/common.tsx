// Building blocks shared by the Booked, Live and Delivered screens. The
// wording and the rules for when each shows are TrackPage.tsx's, unchanged.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell, BellRing, CheckCircle2, ChevronDown, Copy, Eye, EyeOff, Headphones, Hourglass, Key, Loader2,
  MessageSquare, PackageCheck, Phone, Quote, X,
} from 'lucide-react';
import { formatUAETime, formatWindow } from '@/src/lib/utils';
import { orgBrand, orgDispatchNumber } from '@/src/lib/org';
import { finishedWaits, money, waitForLeg, waitForStop, waitedText, waitPlace, waitView } from '@/src/lib/waiting';
import ShareLocation from '../ShareLocation';
import { shortPlace, withEmirate } from '@/src/lib/place';
import type { TrackData } from './useTrackJob';
import type { TrackView } from './model';
import { ActionButton, tel, wa } from './helpers';

export interface ScreenProps {
  v: TrackView;
  d: TrackData;
  token: string;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-nokael-border bg-white p-4 ${className}`}>{children}</section>;
}

/** Initial, name, vehicle · plate. */
const titleCase = (n: string) => n.trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/**
 * The driver card: initial, name, car · plate. Tapping it opens the details —
 * who the driver is and the car to look out for, with the plate shown large so
 * the client can match it to the car that arrives.
 */
/** `onOpen`: the live sheet grows to its tall position so the whole card shows. */
export function DriverRow({ v, right, onOpen }: { v: TrackView; right?: ReactNode; onOpen?: () => void }) {
  const [open, setOpen] = useState(false);
  const detailsRef = useRef<HTMLDivElement>(null);
  // Opened inside the sheet: scroll the sheet so the whole card is in view.
  useEffect(() => {
    if (!open) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => detailsRef.current?.parentElement?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' }));
  }, [open]);
  if (!v.job.driver_id) {
    return <p className="text-sm text-nokael-text-muted">A driver hasn't been assigned yet. Dispatch can help with any questions.</p>;
  }
  const dr = v.driver;
  const name = dr?.full_name ? titleCase(dr.full_name) : `Your ${orgBrand()} driver`;
  const car = [dr?.vehicle_make, dr?.vehicle_model].filter(Boolean).join(' ');
  const rows: [string, string | null | undefined][] = [
    ['Car', car || null],
    ['Type', dr?.vehicle_type ? titleCase(dr.vehicle_type) : null],
  ];
  return (
    <div>
      <button
        type="button"
        onClick={() => { if (!open) onOpen?.(); setOpen(o => !o); }}
        aria-expanded={open}
        aria-label={`${name}, ${open ? 'hide' : 'show'} driver and car details`}
        className="w-full flex items-center gap-3 text-left min-h-[48px]"
      >
        <span className="w-12 h-12 rounded-full bg-nokael-primary text-white flex items-center justify-center text-lg font-bold shrink-0" aria-hidden>
          {name.charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-nokael-primary truncate">{name}</span>
          <span className="block text-[13px] text-nokael-text-muted truncate">
            {[v.vehicle, dr?.vehicle_plate].filter(Boolean).join(' · ') || `Verified ${orgBrand()} courier`}
          </span>
        </span>
        {right}
        <ChevronDown className={`w-5 h-5 shrink-0 text-nokael-text-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div ref={detailsRef} className="mt-3 pt-3 border-t border-nokael-border space-y-3 animate-[fadeIn_.2s_ease-out]">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-nokael-success">
            <CheckCircle2 className="w-4 h-4" /> Verified {orgBrand()} driver
          </p>
          {dr?.vehicle_plate && (
            <div>
              <p className="info-label">Look for this plate</p>
              <span className="track-plate">{dr.vehicle_plate}</span>
            </div>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-nokael-text-muted">Driver</dt><dd className="font-semibold text-nokael-primary">{name}</dd>
            {rows.filter(([, val]) => val).map(([k, val]) => (
              <div key={k} className="contents">
                <dt className="text-nokael-text-muted">{k}</dt><dd className="font-semibold text-nokael-primary">{val}</dd>
              </div>
            ))}
          </dl>
          <p className="text-[12px] text-nokael-text-muted">
            Only hand over to this driver, and only with your code. If a different person or car arrives, call dispatch before handing anything over.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Who the client can reach, said in full on every option, so nobody has to
 * guess whether "WhatsApp" means the driver or the office. The driver's phone
 * only once tracking is open (as before).
 */
export function ContactSheet({ v, onClose, only }: { v: TrackView; onClose: () => void; only?: 'driver' | 'dispatch' }) {
  const livePhone = v.isActive && v.live ? v.driver?.phone : null;
  const phone = only === 'dispatch' ? null : livePhone;
  const name = v.driverFirst || 'the driver';
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  const row = 'flex items-center gap-3 w-full min-h-[56px] px-4 rounded-2xl bg-white border border-nokael-border text-left no-underline active:scale-[0.99] transition-transform';
  const icon = (dark: boolean) => `w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${dark ? 'bg-nokael-primary text-white' : 'bg-nokael-accent-light text-nokael-accent'}`;
  // Rendered at page level: the glass panels around the buttons (backdrop-filter)
  // would otherwise trap a fixed overlay inside them.
  return createPortal(
    <div className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-black/45 animate-[fadeIn_.2s_ease-out]" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-labelledby="contact-title"
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl bg-nokael-bg p-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl animate-[sheetUp_.28s_ease-out]"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <p id="contact-title" className="text-lg font-bold text-nokael-primary">
            {only === 'driver' ? `Contact ${v.driverFirst || 'your driver'}` : only === 'dispatch' ? `Contact ${orgBrand()} dispatch` : 'Get in touch'}
          </p>
          <button onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-nokael-text-muted hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>

        {phone && (
          <div className="space-y-2">
            <p className="info-label">Your driver · {v.driver?.full_name || name}</p>
            <a href={tel(phone)} className={row}>
              <span className={icon(true)}><Phone className="w-5 h-5" /></span>
              <span><b className="block text-[15px] text-nokael-primary">Call {name}</b><span className="text-[12px] text-nokael-text-muted">Phone call to the driver</span></span>
            </a>
            <a href={wa(phone, `Hi, this is about ${orgBrand()} job ${v.job.job_ref}.`)} target="_blank" rel="noopener noreferrer" className={row}>
              <span className={icon(false)}><MessageSquare className="w-5 h-5" /></span>
              <span><b className="block text-[15px] text-nokael-primary">WhatsApp {name}</b><span className="text-[12px] text-nokael-text-muted">Message the driver</span></span>
            </a>
          </div>
        )}

        {only !== 'driver' && <div className="space-y-2">
          <p className="info-label">{orgBrand()} dispatch · 24/7</p>
          <a href={tel(orgDispatchNumber())} className={row}>
            <span className={icon(!phone)}><Headphones className="w-5 h-5" /></span>
            <span><b className="block text-[15px] text-nokael-primary">Call dispatch</b><span className="text-[12px] text-nokael-text-muted">Questions, changes or a problem</span></span>
          </a>
          <a href={wa(orgDispatchNumber(), v.dispatchMsg)} target="_blank" rel="noopener noreferrer" className={row}>
            <span className={icon(false)}><MessageSquare className="w-5 h-5" /></span>
            <span><b className="block text-[15px] text-nokael-primary">WhatsApp dispatch</b><span className="text-[12px] text-nokael-text-muted">Message the {orgBrand()} team</span></span>
          </a>
        </div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Two buttons, one per person: the driver and dispatch. Each opens Call or
 * WhatsApp for that person, because many clients message rather than call.
 * Before tracking opens (no driver phone yet) it is dispatch only.
 */
export function CallButtons({ v, glass }: { v: TrackView; glass?: boolean }) {
  const [open, setOpen] = useState<'driver' | 'dispatch' | null>(null);
  const phone = v.isActive && v.live ? v.driver?.phone : null;
  const outline = `pill-outline !h-12 !text-[14px] ${glass ? 'track-liquid-inner' : ''}`;
  return (
    <div className="grid grid-cols-2 gap-2">
      {phone ? (
        <button type="button" onClick={() => setOpen('driver')} className="pill-primary !h-12 !text-[14px]" aria-haspopup="dialog">
          <Phone className="w-4.5 h-4.5" /> Contact {v.driverFirst || 'driver'}
        </button>
      ) : (
        <a href={tel(orgDispatchNumber())} className="pill-primary !h-12 !text-[14px]">
          <Headphones className="w-4.5 h-4.5" /> Call dispatch
        </a>
      )}
      {phone ? (
        <button type="button" onClick={() => setOpen('dispatch')} className={outline} aria-haspopup="dialog">
          <Headphones className="w-4.5 h-4.5" /> Contact dispatch
        </button>
      ) : (
        <a href={wa(orgDispatchNumber(), v.dispatchMsg)} target="_blank" rel="noopener noreferrer" className={outline}>
          <MessageSquare className="w-4.5 h-4.5" /> WhatsApp
        </a>
      )}
      {open && <ContactSheet v={v} only={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** Call / message dispatch, at the bottom of the Booked, Delivered and closed screens. */
export function DispatchRow({ v, primary = true }: { v: TrackView; primary?: boolean }) {
  return (
    <section className="grid grid-cols-2 gap-2.5">
      <ActionButton primary={primary} href={tel(orgDispatchNumber())} icon={Headphones} label="Call dispatch" sub="24/7" />
      <ActionButton href={wa(orgDispatchNumber(), v.dispatchMsg)} icon={MessageSquare} label="Message dispatch" sub="WhatsApp" />
    </section>
  );
}

/** Help text under the viewer's own code (TrackPage, unchanged). */
export function codeHelp(v: TrackView): string {
  const { multi, myNextStop, party } = v;
  return `${multi && myNextStop
    ? myNextStop.kind === 'pickup'
      ? 'Give this code to the driver only when you hand over the item.'
      : 'Give this code to the driver only once you have the item in hand.'
    : party === 'sender'
    ? 'Give this code to the driver only when you hand over the package.'
    : 'Give this code to the driver only once you have the package in hand.'} ${orgBrand()} will never ask for it by phone.`;
}

export const codeLabel = (v: TrackView) =>
  v.multi && v.myNextStop ? `Your code for stop ${v.myNextStop.seq}` : v.party === 'sender' ? 'Your pickup code' : 'Your delivery code';

function CodeButtons({ code, d, shown, setShown, big }: { code: string; d: TrackData; shown: boolean; setShown: (f: (v: boolean) => boolean) => void; big?: boolean }) {
  const size = big ? 'h-14 w-14' : 'h-11 w-11';
  return (
    <>
      <button onClick={() => setShown(s => !s)} className={`${size} rounded-xl border border-nokael-border bg-white flex items-center justify-center text-nokael-primary shrink-0`} aria-label={shown ? 'Hide code' : 'Show code'}>
        {shown ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
      </button>
      <button onClick={() => d.copy(code, 'otp')} className={`${size} rounded-xl border border-nokael-border bg-white flex items-center justify-center text-nokael-primary shrink-0`} aria-label="Copy code">
        {d.copied === 'otp' ? <CheckCircle2 className="w-5 h-5 text-nokael-success" /> : <Copy className="w-5 h-5" />}
      </button>
    </>
  );
}

/** The code, big, for the point the driver is at (shown from the start; eye + copy kept). */
export function CodeCard({ v, d }: { v: TrackView; d: TrackData }) {
  const [shown, setShown] = useState(true);
  if (!v.otp) return null;
  return (
    <div className="rounded-3xl bg-nokael-accent-light p-4 space-y-3">
      <p className="flex items-center gap-2 text-[13px] font-semibold text-nokael-accent uppercase tracking-[0.06em]">
        <Key className="w-4 h-4" />
        {v.multi && v.myNextStop ? `Code for stop ${v.myNextStop.seq}` : v.party === 'sender' ? 'Pickup code' : 'Delivery code'}
      </p>
      <div className="flex items-center gap-2">
        <div className="track-code flex-1 min-w-0 h-[72px] rounded-2xl bg-white flex items-center justify-center font-mono font-bold text-nokael-primary whitespace-nowrap select-text">
          {shown ? v.otp : '••••'}
        </div>
        <div className="flex flex-col gap-2"><CodeButtons code={v.otp} d={d} shown={shown} setShown={setShown} /></div>
      </div>
      <p className="text-[13px] text-nokael-primary/80">{codeHelp(v)}</p>
    </div>
  );
}

/** The viewer's code, small, before the driver is near (sender, stop parties). */
export function OwnCodeRow({ v, d, amber, bare, noLabel }: { v: TrackView; d: TrackData; amber?: boolean; bare?: boolean; noLabel?: boolean }) {
  const [shown, setShown] = useState(true);
  if (!v.otp) return null;
  const Wrap = bare ? 'div' : Card;
  return (
    <Wrap className="space-y-2.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          {!noLabel && <p className="flex items-center gap-1.5 text-sm font-semibold text-nokael-primary"><Key className="w-4 h-4 text-nokael-accent" /> {codeLabel(v)}</p>}
          <p className={`font-mono text-2xl font-bold tracking-[0.3em] text-nokael-primary select-text${noLabel ? '' : ' mt-1'}`}>{shown ? v.otp : '••••'}</p>
        </div>
        <CodeButtons code={v.otp} d={d} shown={shown} setShown={setShown} />
      </div>
      <p className="text-[12px] text-nokael-text-muted">{codeHelp(v)}</p>
      {amber && (
        <p className="text-[12px] rounded-lg bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2">
          This code is for <b>receiving</b> the package at delivery. Handing the package over at pickup? You need
          the sender's pickup code instead. Ask {orgBrand()} dispatch for the sender's link.
        </p>
      )}
    </Wrap>
  );
}

/** "Your handover code was used 2:41 pm." */
export function CodeUsedNote({ v }: { v: TrackView }) {
  if (!v.otp || !v.otpUsedAt || !v.isActive) return null;
  return (
    <p className="text-[12px] text-nokael-text-muted flex items-center gap-1.5">
      <CheckCircle2 className="w-3.5 h-3.5 text-nokael-success" /> Your handover code was used {formatUAETime(v.otpUsedAt)}.
    </p>
  );
}

/** Waiting terms up front, before the clock can start. The numbers come from the company's setting. */
export function PolicyLine({ v }: { v: TrackView }) {
  if (!v.isActive || v.waitingNow || !v.policy || (v.party === 'sender' && !v.multi && v.job.driver_pickup_at)) return null;
  return (
    <p className="flex items-start gap-2 rounded-2xl border border-nokael-border bg-white px-4 py-2.5 text-[13px] text-nokael-primary">
      <Hourglass className="w-4 h-4 mt-0.5 shrink-0 text-nokael-accent" />
      <span>{v.policy.charAt(0).toUpperCase() + v.policy.slice(1)}, counted from when the driver arrives. Please be ready for the handover.</span>
    </p>
  );
}

/**
 * Waiting so far, kept on screen for the rest of the job and after delivery,
 * so the client always knows what was charged and why. The sender and the
 * booker see every point; anyone else only the wait at their own point.
 */
export function WaitingSummary({ v }: { v: TrackView }) {
  const { job, party, multi, stops } = v;
  const all = party === 'sender' || party === 'booker';
  const mine = new Set(stops.filter(s => s.mine).map(s => s.id));
  const waits = finishedWaits(job).filter(w => all
    || (multi ? !!w.stop_id && mine.has(w.stop_id) : (party === 'recipient' ? w.leg === 'dropoff' : w.leg === 'pickup')));
  if (!waits.length) return null;
  const cur = waits[0].currency;
  const total = waits.reduce((n, w) => n + waitView(w).charge, 0);
  return (
    <section className="rounded-2xl border border-nokael-border bg-white p-4 space-y-2" aria-label="Waiting time">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-nokael-primary flex items-center gap-2">
          <Hourglass className="w-4 h-4 text-nokael-accent" /> Waiting time
        </p>
        <span className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${total > 0 ? 'text-amber-800 bg-amber-50' : 'text-nokael-success bg-nokael-success/10'}`}>
          {total > 0 ? money(total, cur) : 'No charge'}
        </span>
      </div>
      <ul className="text-[13px] space-y-1">
        {waits.map(w => {
          const wv = waitView(w);
          return (
            <li key={w.id} className="flex justify-between gap-3">
              <span className="text-nokael-text-muted">{waitPlace(w)} · driver waited {wv.minutes} min</span>
              <span className="font-semibold text-nokael-primary whitespace-nowrap">
                {wv.waived ? 'Waived' : wv.charge > 0 ? money(wv.charge, w.currency) : 'Free'}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-[12px] text-nokael-text-muted">
        {waits[0].free_min} min free at each point, then {money(Number(waits[0].block_aed), cur)} per {waits[0].block_min} min, counted from the agreed time or when the package was ready.
        {total > 0 ? ' Added to the invoice for this job.' : ''}
      </p>
    </section>
  );
}

/** Push updates for this delivery (hidden where the browser can't do push). */
export function NotifyButton({ v, d }: { v: TrackView; d: TrackData }) {
  if (!v.isActive) return null;
  if (d.push.state === 'off') {
    return (
      <button onClick={d.push.turnOn} disabled={d.push.busy} className="pill-outline w-full disabled:opacity-60">
        {d.push.busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bell className="w-4 h-4" />}
        Notify me about this delivery
      </button>
    );
  }
  if (d.push.state === 'on') {
    return (
      <p className="flex items-center justify-center gap-2 text-[13px] text-nokael-text-muted">
        <BellRing className="w-4 h-4 text-nokael-success" /> You'll get a notification at each step.
      </p>
    );
  }
  return null;
}

/** Sender, before collection: tell the driver the package is ready. */
export function ReadyButton({ v, d, quiet, noHint }: { v: TrackView; d: TrackData; quiet?: boolean; noHint?: boolean }) {
  if (v.multi || v.party !== 'sender' || !v.isActive || v.stage >= 2) return null;
  if (v.job.sender_ready_at) {
    return (
      <p className="text-[13px] text-nokael-text-muted flex items-center gap-1.5">
        <PackageCheck className="w-4 h-4 text-nokael-success" /> You said the package is ready {formatUAETime(v.job.sender_ready_at)}.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <button onClick={d.ready.mark} disabled={d.ready.busy || d.staffView} className={`${quiet ? 'pill-outline !h-12 !text-[14px]' : 'pill-primary'} w-full disabled:opacity-60`}>
        {d.ready.busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <PackageCheck className="w-5 h-5" />} My package is ready
      </button>
      {!quiet && !noHint && <p className="text-[12px] text-nokael-text-muted text-center">Tap when the package is ready for collection. We let your driver know.</p>}
      {d.ready.error && <p className="text-[12px] text-red-600 text-center">{d.ready.error}</p>}
    </div>
  );
}

// DEV mock: ?pinreq=1 pretends dispatch asked for the location 2 min before the page opened.
const MOCK_PIN_REQUEST = import.meta.env.DEV && new URLSearchParams(window.location.search).get('pinreq') === '1'
  ? new Date(Date.now() - 2 * 60_000).toISOString() : null;

/** Exact location from the person at the stop, until the driver gets there. */
export function SharePin({ v, d, token }: ScreenProps) {
  if (!v.shareLeg) return null;
  const mockRequest = import.meta.env.DEV ? MOCK_PIN_REQUEST : null;
  return (
    <ShareLocation
      token={token} place={v.shareLeg.place} hasPin={v.shareLeg.hasPin} disabled={d.staffView} onShared={d.refetch}
      version={v.job.updated_at} mockRequest={mockRequest}
    />
  );
}

/** A grey quoted note: what is being carried. */
export function QuotedNote({ text }: { text?: string | null }) {
  if (!text) return null;
  return (
    <p className="flex items-start gap-2 rounded-2xl bg-slate-100 px-4 py-3 text-[13px] text-nokael-text-main">
      <Quote className="w-4 h-4 mt-0.5 shrink-0 text-nokael-text-muted" /> <span>{text}</span>
    </p>
  );
}

export function Collapsible({ title, icon, children, defaultOpen = false }: { title: string; icon?: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-2xl border border-nokael-border bg-white">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="w-full flex items-center gap-2 px-4 min-h-[52px] text-left">
        {icon}
        <span className="font-semibold text-nokael-primary flex-1">{title}</span>
        <ChevronDown className={`w-5 h-5 text-nokael-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="px-4 pb-4 space-y-4">{children}</div>}
    </section>
  );
}

/**
 * The trip as a vertical line: From/To (or every stop), with names, windows,
 * any waiting, and the item line and waiting terms underneath.
 */
export function TripTimeline({ v }: { v: TrackView }) {
  const { job, multi, stops, curStop, party, isActive, closed } = v;
  const windowFor = (label: string) => v.windows.find(w => w.label === label)?.value;
  const [open, setOpen] = useState<string | null>(null);
  type Point = { key: string; kind: string; mine?: boolean; place: string; full: string; meta: (string | null | undefined)[]; dot: 'done' | 'now' | 'next'; num?: number };
  const points: Point[] = multi
    ? stops.map(s => {
        const w = waitForStop(job, s.id);
        return {
          key: s.id,
          kind: s.kind === 'pickup' ? 'Pickup' : 'Drop-off',
          mine: s.mine,
          num: s.seq,
          place: shortPlace(s.address, s.emirate), full: withEmirate(s.address, s.emirate),
          dot: s.handed_at ? 'done' : s.id === curStop?.id && isActive ? 'now' : 'next',
          meta: [
            s.mine || party === 'booker' ? s.contact_name || s.company : s.company, s.item_note,
            s.handed_at ? `${s.kind === 'pickup' ? 'Collected' : 'Delivered'} ${formatUAETime(s.handed_at)}`
              : s.skipped_at ? 'Not visited (job ended early)'
              : s.arrived_at ? `Driver arrived ${formatUAETime(s.arrived_at)}` : null,
            formatWindow(s.window_start, s.window_end) && !s.handed_at && !s.skipped_at ? `Window ${formatWindow(s.window_start, s.window_end)}` : null,
            w ? waitedText(w) : null,
          ],
        };
      })
    : [
        {
          key: 'from', kind: 'From', place: shortPlace(job.pickup_location, job.pickup_emirate), full: withEmirate(job.pickup_location, job.pickup_emirate),
          dot: v.collected ? 'done' : isActive ? 'now' : 'next',
          meta: [job.sender_name, !closed ? windowFor('Pickup window') && `Window ${windowFor('Pickup window')}` : null,
            (() => { const w = waitForLeg(job, 'pickup'); return w ? waitedText(w) : null; })()],
        },
        {
          key: 'to', kind: 'To', place: shortPlace(job.delivery_location, job.delivery_emirate), full: withEmirate(job.delivery_location, job.delivery_emirate),
          dot: job.status === 'completed' ? 'done' : v.collected && isActive ? 'now' : 'next',
          meta: [job.recipient_name, !closed ? windowFor('Delivery window') && `Window ${windowFor('Delivery window')}` : null,
            (() => { const w = waitForLeg(job, 'dropoff'); return w ? waitedText(w) : null; })()],
        },
      ];
  return (
    <div className="space-y-3">
      <p className="info-label">{multi ? `${stops.length} stops${job.job_kind === 'round_trip' ? ' · round trip' : ''}` : 'Route'}</p>
      <ol className="relative" aria-label={multi ? 'Stops' : 'Route'}>
        {points.map((p, i) => (
          <li key={p.key} className="relative flex gap-3 pb-4 last:pb-0">
            {i < points.length - 1 && <span className="absolute left-[11px] top-6 bottom-0 w-0.5 bg-slate-200" aria-hidden />}
            <span className={`relative z-[1] w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[11px] font-bold ${
              p.dot === 'done' ? 'bg-nokael-success text-white' : p.dot === 'now' ? 'bg-nokael-accent text-white' : 'bg-slate-100 text-nokael-text-muted border border-slate-200'}`}>
              {p.dot === 'done' ? <CheckCircle2 className="w-3.5 h-3.5" /> : p.num ?? (i === 0 ? 'A' : 'B')}
            </span>
            <div className="min-w-0">
              <p className="info-label !mb-0.5">{p.kind}{p.mine && <span className="ml-1.5 text-nokael-accent">· your stop</span>}</p>
              {/* The short name; tap for the full address. */}
              <button type="button" onClick={() => setOpen(o => (o === p.key ? null : p.key))} aria-expanded={open === p.key}
                className="info-value text-left w-full">
                {open === p.key && p.full !== p.place ? p.full : p.place}
                {p.full !== p.place && open !== p.key && <ChevronDown className="inline w-3.5 h-3.5 ml-1 text-nokael-text-muted align-[-2px]" />}
              </button>
              <p className="text-[12px] text-nokael-text-muted">{p.meta.filter(Boolean).join(' · ')}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="text-[12px] text-nokael-text-muted pt-2 border-t border-nokael-border">
        {job.item_type} · {job.urgency} · Booked {formatUAETime(job.created_at)}
        {v.policy && <><br />Includes {v.policy}, counted from when the driver arrives.</>}
      </p>
    </div>
  );
}
