import { Check } from 'lucide-react';
import { formatClock, formatWindow } from '@/src/lib/utils';
import type { TrackView } from './model';
import type { PhaseInfo } from './phase';

/**
 * Booked · Handed over · On the way · Delivered, as dots on a line. Multi-stop jobs
 * keep one segment per stop instead.
 */
export default function StepTracker({ v, p }: { v: TrackView; p: PhaseInfo }) {
  const { job } = v;
  if (v.closed) return null;

  if (v.multi) {
    return (
      <ol className="flex gap-1" aria-label="Stops progress">
        {v.stops.map(s => {
          const done = !!s.handed_at;
          const current = v.isActive && s.id === v.curStop?.id;
          return (
            <li key={s.id} className="flex-1 flex flex-col items-center gap-1.5 text-center min-w-0">
              <span className={`h-1.5 w-full rounded-full ${done ? 'bg-nokael-success' : current ? 'bg-nokael-accent' : 'bg-slate-200'} ${current ? 'animate-pulse' : ''}`} />
              <span className={`text-[11px] leading-tight ${done || current ? 'text-nokael-primary font-semibold' : 'text-nokael-text-muted'}`}>
                {s.seq}{s.mine ? ' · you' : ''}
              </span>
            </li>
          );
        })}
      </ol>
    );
  }

  // The step the job is on is blue; a step only turns blue once it has started
  // (driver at pickup, collected, at drop-off), never just because it is next.
  const atPickup = v.stage === 1 && (!!job.driver_arrived_pickup_at || (p.leg === 'pickup' && p.phase === 'at_point'));
  const atDrop = v.stage >= 3 || (p.leg === 'drop' && p.phase === 'at_point');
  const pickupWhen = formatWindow(job.pickup_window_start, job.pickup_window_end)
    || (job.scheduled_pickup_at ? formatClock(job.scheduled_pickup_at) : '');
  const steps = [
    { label: 'Booked', done: true, cur: false, at: job.created_at, sub: job.driver_id && v.stage < 2 ? 'Driver assigned' : null },
    { label: 'Handed over', done: v.stage >= 2, cur: atPickup, at: job.driver_pickup_at || job.client_pickup_at,
      sub: v.stage < 2 && !atPickup ? pickupWhen || null : atPickup ? 'Driver at pickup' : null },
    { label: 'On the way', done: atDrop, cur: v.stage === 2 && !atDrop, at: job.driver_arrived_delivery_at, sub: null },
    { label: 'Delivered', done: v.stage >= 4, cur: atDrop && v.stage < 4, at: job.client_delivery_at || job.driver_delivery_at, sub: null },
  ];

  return (
    <ol className="grid grid-cols-4" aria-label="Delivery progress">
      {steps.map((s, i) => {
        const isCur = v.isActive && s.cur && !s.done;
        return (
          <li key={s.label} className="relative flex flex-col items-center text-center" aria-current={isCur ? 'step' : undefined}>
            {i > 0 && (
              <span className={`absolute top-[9px] right-1/2 w-full h-0.5 ${s.done || isCur ? 'bg-nokael-success' : 'bg-slate-200'}`} aria-hidden />
            )}
            <span className={`relative z-[1] w-5 h-5 rounded-full flex items-center justify-center ${
              s.done ? 'bg-nokael-success text-white' : isCur ? 'bg-nokael-accent ring-4 ring-nokael-accent/20' : 'bg-white border-2 border-slate-200'}`}>
              {s.done ? <Check className="w-3 h-3" strokeWidth={3} /> : isCur ? <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" /> : null}
            </span>
            <span className={`mt-1.5 text-[11px] leading-tight ${s.done || isCur ? 'text-nokael-primary font-semibold' : 'text-nokael-text-muted'}`}>{s.label}</span>
            <span className="text-[10.5px] leading-tight text-nokael-text-muted tabular-nums min-h-[13px]">
              {s.done && s.at && i > 0 ? formatClock(s.at) : s.sub ?? ''}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
