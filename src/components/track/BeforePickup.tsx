// The Booked screen before the driver reaches pickup (one-way jobs). Same
// pieces and weight as the live sheet: a short title, one stat strip, the
// driver card with its contact pills, one black button for the next thing to
// do, then quiet lines.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCircle2, ChevronDown, Printer } from 'lucide-react';
import { formatUAETime } from '@/src/lib/utils';
import { orgTimeZone } from '@/src/lib/org';
import { money } from '@/src/lib/waiting';
import { routeLine } from '@/src/lib/place';
import { notePath } from '@/src/lib/deliveryNote';
import type { NoteData } from '@/src/lib/deliveryNoteRender';
import type { TrackPayment } from '@/src/types';
import { PaymentCard } from './parts';
import type { TrackData } from './useTrackJob';
import type { TrackView } from './model';

function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

const dayKey = (d: Date | number) => new Date(d).toLocaleDateString('en-CA', { timeZone: orgTimeZone() });
const dayLabel = (iso: string, now: number) => {
  const d = new Date(iso);
  if (dayKey(d) === dayKey(now)) return 'today';
  if (dayKey(d) === dayKey(now + 864e5)) return 'tomorrow';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: orgTimeZone() });
};
/** "12:00 pm" → ["12:00", "pm"], so the strip can set am/pm small, like "km". */
const split = (t: string): [string, string] => { const m = t.match(/^(.*?)\s?(am|pm)$/i); return m ? [m[1], m[2]] : [t, '']; };
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: orgTimeZone() });

/** The window this link is about: pickup for sender / booker, delivery for the recipient. */
function mineOf(v: TrackView) {
  const { job } = v;
  return v.party === 'recipient'
    ? { start: job.delivery_window_start ?? null, end: job.delivery_window_end ?? null }
    : { start: job.pickup_window_start ?? job.scheduled_pickup_at ?? null, end: job.pickup_window_end ?? null };
}

export const hasBeforeTime = (v: TrackView) => { const w = mineOf(v); return !!(w.start ?? w.end); };

/** Title, route line and the stat strip (window · starts in · live map). */
export function BeforeHead({ v }: { v: TrackView }) {
  const now = useNow();
  const { job } = v;
  const w = mineOf(v);
  const first = w.start ?? w.end;
  if (!first) return null;
  const route = routeLine(job.pickup_location, job.pickup_emirate, job.delivery_location, job.delivery_emirate);

  const recipient = v.party === 'recipient';
  const title = `${recipient ? 'Delivery' : 'Pickup'} ${dayLabel(first, now)}`;
  // Start time only: the whole window is under "Handed over" in the step bar.
  const [winMain, winPeriod] = split(time(first));
  const fromLabel = w.start ? (recipient ? 'Expected from' : 'Pickup from') : (recipient ? 'Expected by' : 'Pickup by');

  const startMs = new Date(first).getTime();
  const endMs = w.end ? new Date(w.end).getTime() : null;
  const mins = Math.round((startMs - now) / 60_000);
  const countdown: [string, string] = mins > 0
    ? mins >= 1440 ? [`${Math.round(mins / 1440)}`, mins >= 2160 ? 'days' : 'day']
      : mins >= 60 ? [`${Math.floor(mins / 60)}`, `h${mins % 60 ? ` ${mins % 60} min` : ''}`] : [`${mins}`, 'min']
    : endMs && now < endMs ? ['Now', ''] : ['—', ''];

  // Third box: when the live map opens; the recipient sees the pickup time; no driver yet says so.
  const pickupAt = job.pickup_window_start ?? job.scheduled_pickup_at;
  const third: [string, string, string] = !job.driver_id
    ? ['Soon', '', 'Driver']
    : recipient && pickupAt
      ? [...split(time(pickupAt)), 'Pickup']
      : !v.live && job.tracking_opens_at
        ? [...split(time(job.tracking_opens_at)), 'Live map']
        : ['Open', '', 'Live map'];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[28px] font-bold tracking-[-0.02em] text-nokael-primary leading-tight">{title}</h1>
        <p className="text-[15px] text-nokael-text-muted mt-1">{route}</p>
      </div>
      <div className="stat-strip px-1">
        <div><p>{winMain}<small> {winPeriod}</small></p><span>{fromLabel}</span></div>
        <div><p>{countdown[0]}<small> {countdown[1]}</small></p><span>{mins > 0 ? 'Starts in' : 'Window'}</span></div>
        <div><p className={third[0] === 'Soon' ? 'text-slate-300' : ''}>{third[0]}<small> {third[1]}</small></p><span>{third[2]}</span></div>
      </div>
    </div>
  );
}

/**
 * The one black button: the next thing to do before pickup. An unprinted
 * delivery note comes first; the sender's "My package is ready" is
 * ReadyButton's (its own busy / error states); otherwise notifications.
 * Returns null when ReadyButton should be the black button, or nothing is left.
 */
export function NextAction({ v, d, token, note }: { v: TrackView; d: TrackData; token: string; note: NoteData | null }) {
  const qs = new URLSearchParams(window.location.search).has('mock') ? '?mock=1' : '';
  if (note && !note.printed_at) {
    return (
      <div className="space-y-2">
        <Link to={`${notePath(token)}${qs}`} className="pill-primary"><Printer className="w-5 h-5" /> Print delivery note</Link>
        <p className="text-[12px] text-nokael-text-muted text-center">2 copies on A4, handed to the driver with the documents.</p>
      </div>
    );
  }
  if (v.party === 'sender' && !v.job.sender_ready_at) return null;
  if (d.push.state === 'off') {
    return (
      <button onClick={d.push.turnOn} disabled={d.push.busy} className="pill-primary disabled:opacity-60">
        <Bell className="w-5 h-5" /> Notify me at each step
      </button>
    );
  }
  return null;
}

/** Quiet line once the note is printed: reprint / edit. */
export function NoteLine({ note, token }: { note: NoteData; token: string }) {
  if (!note.printed_at) return null;
  const qs = new URLSearchParams(window.location.search).has('mock') ? '?mock=1' : '';
  return (
    <p className="text-[13px] text-nokael-text-muted flex items-center gap-1.5 flex-wrap px-1">
      <CheckCircle2 className="w-4 h-4 text-nokael-success" /> Delivery note printed {formatUAETime(note.printed_at)}.
      <Link to={`${notePath(token)}${qs}`} className="underline font-medium text-nokael-primary">Print again</Link>
      {note.editable && <Link to={`${notePath(token)}${qs ? `${qs}&` : '?'}edit=1`} className="underline font-medium text-nokael-primary">Edit list</Link>}
    </p>
  );
}

/** Booker: "Paid · AED 350 · INV-…" as one quiet line; tap for the payment card. */
export function PaymentLine({ payment, jobRef }: { payment: TrackPayment; jobRef: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <PaymentCard payment={payment} jobRef={jobRef} />;
  const state = payment.status === 'paid' ? 'Paid' : payment.status === 'unbilled' ? 'Invoice to follow' : payment.status === 'overdue' ? 'Overdue' : 'Payment due';
  const amount = payment.amount != null ? money(Number(payment.amount), payment.currency) : null;
  return (
    <button type="button" onClick={() => setOpen(true)}
      className="w-full flex items-center justify-between gap-3 px-1 text-left text-[13px] text-nokael-text-muted">
      <span className="min-w-0 truncate">
        <span className={`font-semibold ${payment.status === 'paid' ? 'text-nokael-success' : payment.status === 'overdue' ? 'text-red-700' : 'text-nokael-primary'}`}>{state}</span>
        {[amount, payment.invoice_number].filter(Boolean).map(x => ` · ${x}`).join('')}
      </span>
      <ChevronDown className="w-4 h-4 shrink-0" />
    </button>
  );
}
