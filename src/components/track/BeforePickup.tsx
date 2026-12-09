// The Booked screen before the driver reaches pickup (one-way jobs): when it
// happens, what to do before then, and what happens after, in Nokael's steps.
import { useEffect, useState, type ReactNode } from 'react';
import { Bell, Check, ChevronDown, FileText, Key, MapPin, PackageCheck } from 'lucide-react';
import { formatClock, formatWindow } from '@/src/lib/utils';
import { orgTimeZone } from '@/src/lib/org';
import { money } from '@/src/lib/waiting';
import { shortPlace } from '@/src/lib/place';
import type { TrackPayment } from '@/src/types';
import { Card, NotifyButton, OwnCodeRow, ReadyButton, SharePin, codeLabel, type ScreenProps } from './common';
import { PaymentCard } from './parts';
import { NoteButtons, noteSummary } from './NoteCard';
import type { NoteData } from '@/src/lib/deliveryNoteRender';
import type { TrackView } from './model';

/** Re-render every 30 s so the countdown stays right. */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: orgTimeZone() });

/** "in 1 h 27 min", "in 12 min". */
function inTime(ms: number) {
  const min = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(min / 60), m = min % 60;
  return `in ${h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`}`;
}

/** The window this person cares about: pickup for sender / booker, delivery for the recipient. */
function windowOf(v: TrackView) {
  const { job } = v;
  const mine = v.party === 'recipient'
    ? { start: job.delivery_window_start, end: job.delivery_window_end }
    : { start: job.pickup_window_start ?? job.scheduled_pickup_at, end: job.pickup_window_end };
  const pickup = { start: job.pickup_window_start ?? job.scheduled_pickup_at, end: job.pickup_window_end };
  return { mine, pickup };
}

/** Title + countdown line. Null when the job has no time yet (the old title is kept). */
export function useBeforeHero(v: TrackView): { title: string; sub: string } | null {
  const now = useNow();
  const { mine, pickup } = windowOf(v);
  const start = mine.start ?? mine.end;
  if (!start) return null;
  const startMs = new Date(mine.start ?? mine.end!).getTime();
  const endMs = mine.end ? new Date(mine.end).getTime() : null;
  const today = dayKey(new Date(start)) === dayKey(new Date(now));
  const when = formatWindow(mine.start, mine.end);
  const recipient = v.party === 'recipient';
  const title = recipient
    ? `Expected with you ${today ? 'today, ' : ''}${when}`
    : `Pickup ${today ? 'today, ' : ''}${when}`;

  const count = now < startMs
    ? `Starts ${inTime(startMs - now)}`
    : endMs && now < endMs ? `Window open now, until ${formatClock(mine.end!)}` : 'Running late? Dispatch will update you';
  const driver = v.driverFirst || 'Your driver';
  const extra = !v.job.driver_id
    ? 'A driver is assigned before then'
    : recipient
      ? `${driver} collects ${formatWindow(pickup.start, pickup.end) ? `at ${formatWindow(pickup.start, pickup.end)}` : 'first'}, then comes straight to you`
      : `${driver} arrives in this window`;
  const tracking = v.job.driver_id && !v.live && v.job.tracking_opens_at ? ` · live tracking from ${formatClock(v.job.tracking_opens_at)}` : '';
  return { title, sub: `${count} · ${extra}${tracking}` };
}

function Step({ done, icon, title, sub, children }: { done?: boolean; icon: ReactNode; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center ${done ? 'bg-nokael-success text-white' : 'bg-nokael-accent-light text-nokael-accent'}`}>
        {done ? <Check className="w-4 h-4" strokeWidth={3} /> : icon}
      </span>
      <div className="min-w-0 flex-1 space-y-2 pt-1">
        <div>
          <p className={`text-[15px] font-semibold ${done ? 'text-nokael-text-muted' : 'text-nokael-primary'}`}>{title}</p>
          {sub && <p className="text-[13px] text-nokael-text-muted">{sub}</p>}
        </div>
        {!done && children}
      </div>
    </li>
  );
}

/** "Get ready": each line ticks itself from what the job already records. */
export function GetReady({ v, d, token, note }: ScreenProps & { note: NoteData | null }) {
  const { job, party } = v;
  const sender = party === 'sender';
  const items: ReactNode[] = [];

  if (note) {
    items.push(
      <Step key="note" done={!!note.printed_at} icon={<FileText className="w-4 h-4" />}
        title={note.printed_at ? 'Delivery note printed' : 'Print 2 copies of the delivery note'}
        sub={note.printed_at ? noteSummary(note) : 'Hand both to the driver with the documents. The receiver signs and stamps one.'}>
        <NoteButtons note={note} token={token} />
      </Step>,
    );
  }
  if (v.showOtpCard && party !== 'recipient') {
    items.push(
      <Step key="code" icon={<Key className="w-4 h-4" />} title={`Have ${codeLabel(v).toLowerCase()} ready`}>
        <OwnCodeRow v={v} d={d} bare noLabel />
      </Step>,
    );
  }
  if (v.shareLeg) {
    items.push(
      <Step key="pin" icon={<MapPin className="w-4 h-4" />} title="Share your exact location"
        sub={`So the driver comes straight to you at the ${v.shareLeg.place}.`}>
        <SharePin v={v} d={d} token={token} />
      </Step>,
    );
  }
  if (sender) {
    items.push(
      <Step key="ready" done={!!job.sender_ready_at} icon={<PackageCheck className="w-4 h-4" />}
        title={job.sender_ready_at ? 'Package marked ready' : 'Tell us when the package is ready'}
        sub={job.sender_ready_at ? `You tapped it ${formatClock(job.sender_ready_at)}.` : undefined}>
        <ReadyButton v={v} d={d} />
      </Step>,
    );
  }
  if (d.push.state === 'off' || d.push.state === 'on') {
    items.push(
      <Step key="push" done={d.push.state === 'on'} icon={<Bell className="w-4 h-4" />}
        title={d.push.state === 'on' ? 'Notifications on' : 'Get a notification at each step'}>
        <NotifyButton v={v} d={d} />
      </Step>,
    );
  }
  if (!items.length) return null;
  return (
    <Card className="space-y-4">
      <p className="info-label !mb-0">Get ready</p>
      <ol className="space-y-4">{items}</ol>
    </Card>
  );
}

/** "What happens next": the job's own steps, in four lines. */
export function WhatNext({ v, hasNote }: { v: TrackView; hasNote: boolean }) {
  const { job, party, driver } = v;
  const from = shortPlace(job.pickup_location, job.pickup_emirate);
  const to = shortPlace(job.delivery_location, job.delivery_emirate);
  const { pickup } = windowOf(v);
  const pickupWhen = formatWindow(pickup.start, pickup.end);
  const dropWhen = formatWindow(job.delivery_window_start, job.delivery_window_end);
  const plate = [driver?.vehicle_plate, v.vehicle].filter(Boolean).join(' · ');
  const waiting = v.policy ? `${v.policy.charAt(0).toUpperCase()}${v.policy.slice(1)}, counted from when the driver arrives.` : null;
  const driverName = v.driverFirst || 'The driver';

  const lines: { title: string; sub?: string | null }[] = party === 'recipient'
    ? [
        { title: `${driverName} collects from ${from}`, sub: pickupWhen ? `Pickup ${pickupWhen}` : null },
        { title: `Straight to you at ${to}`, sub: [dropWhen ? `Expected ${dropWhen}` : null, 'Your code appears on this page when the driver is close'].filter(Boolean).join(' · ') },
        { title: 'Check the plate, then give your code', sub: plate ? `Look for ${plate}` : 'Only once you have the package in hand' },
        { title: 'Your certificate of custody', sub: 'Every handover, with times, appears on this link' },
      ]
    : [
        { title: `${driverName} arrives at ${from}`, sub: [pickupWhen, waiting].filter(Boolean).join(' · ') || null },
        {
          title: party === 'sender' ? 'Check the plate, then give your code' : 'The sender checks the plate and gives the pickup code',
          sub: plate ? `Look for ${plate}` : 'Only hand over to a verified driver',
        },
        { title: `Straight to ${to}`, sub: dropWhen ? `Delivery window ${dropWhen}` : job.recipient_name ? `For ${job.recipient_name}` : null },
        {
          title: `The recipient gives their code${hasNote ? ' and signs the delivery note' : ''}`,
          sub: 'Your certificate of custody appears on this link',
        },
      ];

  return (
    <Card className="space-y-4">
      <p className="info-label !mb-0">What happens next</p>
      <ol className="relative space-y-4">
        {lines.map((l, i) => (
          <li key={i} className="relative flex gap-3">
            {i < lines.length - 1 && <span className="absolute left-[11px] top-7 -bottom-4 w-0.5 bg-slate-200" aria-hidden />}
            <span className="relative z-[1] w-6 h-6 rounded-full shrink-0 bg-slate-100 border border-slate-200 text-nokael-text-muted text-[11px] font-bold flex items-center justify-center">{i + 1}</span>
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-nokael-primary">{l.title}</p>
              {l.sub && <p className="text-[13px] text-nokael-text-muted">{l.sub}</p>}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Booker: one line, "Paid · AED 350 · INV-…"; tap for the payment card. */
export function PaymentLine({ payment, jobRef }: { payment: TrackPayment; jobRef: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <PaymentCard payment={payment} jobRef={jobRef} />;
  const state = payment.status === 'paid' ? 'Paid' : payment.status === 'unbilled' ? 'Invoice to follow' : payment.status === 'overdue' ? 'Overdue' : 'Payment due';
  const amount = payment.amount != null ? money(Number(payment.amount), payment.currency) : null;
  return (
    <button type="button" onClick={() => setOpen(true)} aria-expanded={false}
      className="w-full flex items-center justify-between gap-3 rounded-2xl border border-nokael-border bg-white px-4 py-3 text-left text-[14px]">
      <span className="min-w-0 truncate">
        <span className={`font-semibold ${payment.status === 'paid' ? 'text-nokael-success' : payment.status === 'overdue' ? 'text-red-700' : 'text-nokael-primary'}`}>{state}</span>
        <span className="text-nokael-text-muted">{[amount, payment.invoice_number].filter(Boolean).map(x => ` · ${x}`).join('')}</span>
      </span>
      <ChevronDown className="w-4 h-4 shrink-0 text-nokael-text-muted" />
    </button>
  );
}
