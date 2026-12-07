// Moved from TrackPage.tsx unchanged, except BookerCodes, which can now be
// collapsed and told which point is active (the driver is near or there).
import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronDown, Copy, Hourglass, Key, MessageSquare, X } from 'lucide-react';
import { formatClock, formatUAETime } from '@/src/lib/utils';
import { Job, TrackPayment, TrackWait, isStopJob } from '@/src/types';
import { orgBrand, orgDispatchNumber, orgTimeZone } from '@/src/lib/org';
import { money, waitView } from '@/src/lib/waiting';
import { ReviewCard } from '../AfterDelivery';
import { wa } from './helpers';

const mmss = (sec: number) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * Where a wait stands, to the second, by the server's rule (whole minutes;
 * charge = ceil((minutes - free) / block) × amount): the free minutes counting
 * down, the minute after them before the first charge, then the charge so far
 * and when the next one is added. So the client is never surprised by it.
 */
export function waitClock(w: TrackWait, now: number) {
  const v = waitView(w, now);
  const start = new Date(w.clock_start).getTime();
  const sec = (now - start) / 1000;
  const free = w.free_min * 60;
  const block = Math.max(w.block_min, 1);
  const amount = money(Number(w.block_aed), w.currency);
  // The charge goes up when the whole minutes pass free + k·block (k = blocks charged so far).
  const blocks = Math.ceil(Math.max(0, v.minutes - w.free_min) / block);
  const nextAt = (w.free_min + blocks * block + 1) * 60;
  return {
    v,
    state: v.early ? 'early' as const : sec < free ? 'free' as const : blocks === 0 ? 'grace' as const : 'charged' as const,
    freeLeft: mmss(free - sec),
    freeDone: Math.min(1, Math.max(0, sec / free)),
    nextIn: mmss(nextAt - sec),
    amount,
    rate: `${amount} per started ${w.block_min} min`,
    charge: money(v.charge, w.currency),
  };
}

function useSecond() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/**
 * Live waiting clock once the driver is at a point. `compact` is the code
 * screen's version (no help line, same numbers).
 */
export function WaitTimer({ wait, readyHint, compact }: { wait: TrackWait; readyHint?: boolean; compact?: boolean }) {
  const now = useSecond();
  const c = waitClock(wait, now);
  const amber = c.state === 'grace' || c.state === 'charged';
  const warn = c.state === 'free' && c.freeDone >= 0.8;
  return (
    <div className={`rounded-2xl ${compact ? 'px-3 py-2.5' : 'px-4 py-3'} ${amber ? 'bg-amber-50 border border-amber-200' : 'bg-white border border-nokael-border'}`} role="timer" aria-live="off">
      {c.state === 'early' ? (
        <>
          <p className="flex items-center gap-2 text-[15px] font-bold text-nokael-primary">
            <Hourglass className="w-4.5 h-4.5 shrink-0 text-nokael-accent" /> Driver arrived early
          </p>
          <p className="text-[13px] text-nokael-text-muted mt-0.5">
            Your {wait.free_min} free minutes start at {formatClock(wait.clock_start)}
            {readyHint ? ', or when you tap "My package is ready"' : ''}. Then {c.rate}.
          </p>
        </>
      ) : c.state === 'free' ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[14px] font-semibold text-nokael-primary">
              <Hourglass className={`w-4.5 h-4.5 shrink-0 ${warn ? 'text-amber-600' : 'text-nokael-accent'}`} /> Free waiting time
            </p>
            <p className={`font-mono tabular-nums text-[22px] font-bold leading-none ${warn ? 'text-amber-700' : 'text-nokael-primary'}`}>
              {c.freeLeft}<span className="font-sans text-[12px] font-semibold text-nokael-text-muted"> left</span>
            </p>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-slate-200 overflow-hidden" aria-hidden>
            <div className={`h-full rounded-full transition-[width] duration-1000 ease-linear ${warn ? 'bg-amber-500' : 'bg-nokael-accent'}`} style={{ width: `${c.freeDone * 100}%` }} />
          </div>
          <p className="text-[12.5px] text-nokael-text-muted mt-1.5">
            The driver is waiting. After {wait.free_min} free minutes, waiting costs <b className="text-nokael-primary">{c.rate}</b>.
          </p>
        </>
      ) : c.state === 'grace' ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[14px] font-bold text-amber-800">
              <Hourglass className="w-4.5 h-4.5 shrink-0 text-amber-600" /> Free time is over
            </p>
            <p className="font-mono tabular-nums text-[22px] font-bold leading-none text-amber-800">{c.nextIn}</p>
          </div>
          <p className="text-[12.5px] text-amber-900 mt-1.5">
            <b>{c.amount}</b> will be added in {c.nextIn} unless the handover is done. Then {c.rate}.
          </p>
        </>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[14px] font-bold text-amber-800">
              <Hourglass className="w-4.5 h-4.5 shrink-0 text-amber-600" /> Waiting charge so far
            </p>
            <p className="tabular-nums text-[22px] font-bold leading-none text-amber-800">{c.charge}</p>
          </div>
          <p className="text-[12.5px] text-amber-900 mt-1.5">
            Driver waiting {c.v.minutes} min. Another <b>{c.amount}</b> in <span className="font-mono tabular-nums">{c.nextIn}</span> unless the handover is done.
          </p>
        </>
      )}
    </div>
  );
}

/** "How did we do?" over the page once the job is delivered (once per link). */
export function ReviewPopup({ token, staff, onClose }: { token: string; staff: boolean; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center bg-black/45 animate-[fadeIn_.2s_ease-out]" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-labelledby="review-popup-title"
        className="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-nokael-bg p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl animate-[sheetUp_.28s_ease-out]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-1 pb-3">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-full bg-nokael-success/10 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-6 h-6 text-nokael-success" />
            </span>
            <div>
              <p id="review-popup-title" className="text-lg font-bold text-nokael-primary leading-tight">Delivered</p>
              <p className="text-[13px] text-nokael-text-muted">How did {orgBrand()} do?</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="w-11 h-11 -mr-1 rounded-full flex items-center justify-center text-nokael-text-muted hover:bg-slate-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <ReviewCard token={token} staff={staff} />
      </div>
    </div>
  );
}

/**
 * Booker link: both handover codes (one-way) or every stop's code (multi-stop),
 * each marked used once its handover is done. The booker often relays them,
 * so the card says who each one is for.
 *
 * `activeKey` ('pickup' | 'delivery' | a stop id) marks the point the driver is
 * near or at; `collapsible` folds the list under its title until tapped.
 */
export function BookerCodes({ job, stage, copied, onCopy, activeKey, collapsible }: {
  job: Job; stage: number; copied: string | null; onCopy: (text: string, key: string) => void;
  activeKey?: string | null; collapsible?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible);
  type Row = { key: string; label: string; hint: string; code?: string | null; usedAt?: string | null; here: boolean };
  const rows: Row[] = isStopJob(job)
    ? (job.stops ?? []).filter(s => !s.skipped_at).map(s => ({
        key: s.id,
        label: `Stop ${s.seq} · ${s.kind === 'pickup' ? 'pickup' : 'drop-off'} code`,
        hint: s.kind === 'pickup' ? 'Given to the driver when the item is handed over' : 'Given to the driver once the item is received',
        code: s.otp,
        usedAt: s.handed_at,
        here: (!!s.arrived_at && !s.handed_at) || activeKey === s.id,
      }))
    : [
        {
          key: 'pickup', label: 'Pickup code', hint: 'Give to the driver at collection',
          code: job.otp_pickup, usedAt: job.driver_pickup_at || job.client_pickup_at,
          here: (!!job.driver_arrived_pickup_at && stage < 2) || activeKey === 'pickup',
        },
        {
          key: 'delivery', label: 'Delivery code', hint: 'Give to the driver at drop-off',
          code: job.otp_delivery, usedAt: job.client_delivery_at || job.driver_delivery_at,
          here: stage === 3 || activeKey === 'delivery',
        },
      ];
  if (!rows.some(r => r.code || r.usedAt)) return null;
  const arrivedHere = (r: Row) => isStopJob(job)
    ? !!(job.stops ?? []).find(s => s.id === r.key)?.arrived_at
    : r.key === 'pickup' ? !!job.driver_arrived_pickup_at : !!job.driver_arrived_delivery_at;
  return (
    <section className="rounded-2xl border border-nokael-border bg-white p-4 space-y-3">
      <button
        type="button"
        onClick={() => collapsible && setOpen(o => !o)}
        className={`w-full flex items-center gap-2 text-left ${collapsible ? 'min-h-[44px] -my-2' : 'cursor-default'}`}
        aria-expanded={collapsible ? open : undefined}
      >
        <Key className="w-4 h-4 text-nokael-accent" />
        <span className="font-semibold text-nokael-primary flex-1">Handover codes</span>
        {collapsible && <ChevronDown className={`w-5 h-5 text-nokael-text-muted transition-transform ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && (
        <>
          <p className="text-[13px] text-nokael-text-muted">
            You booked this delivery, so you can see every code. Pass each one only to the person at that handover, or give it to
            the driver yourself if you are there. {orgBrand()} will never ask for a code by phone.
          </p>
          <ul className="space-y-2.5">
            {rows.map(r => (
              <li key={r.key} className={`rounded-xl border px-3 py-2.5 ${r.here && !r.usedAt ? 'border-nokael-accent ring-2 ring-nokael-accent/30' : 'border-nokael-border'}`}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-nokael-primary">{r.label}</p>
                    <p className="text-[12px] text-nokael-text-muted">
                      {r.usedAt ? `Used ${formatUAETime(r.usedAt)}` : r.here ? (arrivedHere(r) ? 'Driver is there now' : 'Driver is nearly there') : r.hint}
                    </p>
                  </div>
                  {r.usedAt ? (
                    <CheckCircle2 className="w-5 h-5 text-nokael-success shrink-0" aria-label="Used" />
                  ) : r.code ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-xl font-bold tracking-[0.25em] text-nokael-primary select-text">{r.code.trim()}</span>
                      <button onClick={() => onCopy(r.code!.trim(), `otp-${r.key}`)} className="h-11 w-11 rounded-xl border border-nokael-border bg-white flex items-center justify-center text-nokael-primary" aria-label={`Copy ${r.label}`}>
                        {copied === `otp-${r.key}` ? <CheckCircle2 className="w-5 h-5 text-nokael-success" /> : <Copy className="w-5 h-5" />}
                      </button>
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Booker link: what is owed for this job. Overdue is judged in the company's time zone. */
export function PaymentCard({ payment, jobRef }: { payment: TrackPayment; jobRef: string }) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: orgTimeZone() });
  const paid = payment.status === 'paid';
  const overdue = !paid && payment.status !== 'unbilled' && !!payment.due_date && payment.due_date < today;
  const dueText = payment.due_date
    ? new Date(`${payment.due_date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;
  const amount = payment.amount != null ? money(Number(payment.amount), payment.currency) : null;
  const state = paid
    ? { text: payment.paid_at ? `Paid ${formatUAETime(payment.paid_at)}` : 'Paid', cls: 'text-nokael-success bg-nokael-success/10' }
    : overdue
      ? { text: `Overdue since ${dueText}`, cls: 'text-red-700 bg-red-50' }
      : payment.status === 'unbilled'
        ? { text: 'Invoice to follow', cls: 'text-nokael-text-muted bg-slate-100' }
        : { text: dueText ? `Due by ${dueText}` : 'Due', cls: 'text-amber-800 bg-amber-50' };
  return (
    <section className="rounded-2xl border border-nokael-border bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-semibold text-nokael-primary">Payment</p>
        <span className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${state.cls}`}>{state.text}</span>
      </div>
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {amount && (
          <div className="flex gap-1.5"><dt className="text-nokael-text-muted">Amount</dt><dd className="font-semibold text-nokael-primary">{amount}</dd></div>
        )}
        {payment.invoice_number && (
          <div className="flex gap-1.5"><dt className="text-nokael-text-muted">Invoice</dt><dd className="font-semibold text-nokael-primary">{payment.invoice_number}</dd></div>
        )}
      </dl>
      {!paid && (
        <a href={wa(orgDispatchNumber(), `Hi ${orgBrand()}, about payment for job ${jobRef}${payment.invoice_number ? ` (${payment.invoice_number})` : ''}.`)}
          target="_blank" rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 rounded-xl border border-nokael-border px-4 min-h-[44px] text-sm font-semibold text-nokael-accent no-underline hover:bg-nokael-accent-light">
          <MessageSquare className="w-4 h-4" /> Ask dispatch about payment
        </a>
      )}
    </section>
  );
}
