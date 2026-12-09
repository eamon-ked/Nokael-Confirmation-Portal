// Shared wording and small pieces of the client tracking page (/:token/track).
// Moved from TrackPage.tsx unchanged, apart from the exports.
import { Phone } from 'lucide-react';
import { formatClock, formatUAETime, formatWindow } from '@/src/lib/utils';
import { Job, TrackStop, isStopJob } from '@/src/types';
import { shortPlace } from '@/src/lib/place';

export type Party = 'sender' | 'recipient' | 'booker';

export const ACTIVE_POLL_MS = 20000;
export const AT_POINT_POLL_MS = 8000;
export const STALE_LOCATION_MS = 5 * 60 * 1000;

export const tel = (p: string) => `tel:${p.startsWith('+') ? p : `+${p.replace(/\D/g, '')}`}`;
export const wa = (p: string, text: string) => `https://wa.me/${p.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

/** 0 booked · 1 driver assigned · 2 collected · 3 arrived at delivery · 4 completed. */
export function stageOf(job: Job): number {
  if (job.status === 'completed') return 4;
  if (job.driver_arrived_delivery_at) return 3;
  if (job.driver_pickup_at || job.client_pickup_at) return 2;
  if (job.driver_id) return 1;
  return 0;
}

/** Multi-stop: the bar's "collected" stage means any handover happened. */
export function multiStageOf(job: Job): number {
  const stops = job.stops ?? [];
  const cur = currentStopOf(job);
  return job.status === 'completed' ? 4
    : cur?.arrived_at && cur.kind === 'drop' ? 3
    : stops.some(s => s.handed_at) ? 2
    : job.driver_id ? 1 : 0;
}

export const jobStage = (job: Job) => (isStopJob(job) ? multiStageOf(job) : stageOf(job));

/**
 * Live tracking (map, ETA, driver's phone) opens an hour before the pickup
 * starts, or as soon as the driver reaches the pickup. The server withholds
 * the driver's position until then (get_job_by_token); this only words it.
 */
export function trackingOpen(job: Job, stage: number): boolean {
  if (!job.tracking_opens_at || stage >= 2 || job.driver_arrived_pickup_at) return true;
  return Date.now() >= new Date(job.tracking_opens_at).getTime();
}

export function headline(job: Job, stage: number, party: Party): { title: string; sub: string } {
  switch (stage) {
    case 4:
      return { title: 'Delivered', sub: `Received ${formatUAETime(job.client_delivery_at || job.driver_delivery_at)}. Your custody certificate is ready.` };
    case 3:
      return { title: 'Driver has arrived', sub: `At ${shortPlace(job.delivery_location, job.delivery_emirate)}. ${party === 'recipient' ? 'Have your code ready.' : 'Handover to recipient in progress.'}` };
    case 2:
      return { title: 'On the way', sub: `Collected ${formatUAETime(job.driver_pickup_at || job.client_pickup_at)}, heading to ${shortPlace(job.delivery_location, job.delivery_emirate)}.` };
    case 1:
      if (job.driver_arrived_pickup_at) {
        return { title: 'Driver at pickup', sub: `Arrived at ${shortPlace(job.pickup_location, job.pickup_emirate)}. ${party === 'sender' ? 'Hand over the package with your code.' : 'Collection in progress.'}` };
      }
      if (!trackingOpen(job, stage)) {
        return {
          title: 'Driver assigned',
          sub: `Live tracking starts ${formatClock(job.tracking_opens_at!)}, an hour before ${party === 'sender' ? 'your pickup window' : 'pickup'}.`,
        };
      }
      return { title: 'Driver on the way to pickup', sub: `Heading to ${shortPlace(job.pickup_location, job.pickup_emirate)}.` };
    default: {
      const pickupWindow = formatWindow(job.pickup_window_start, job.pickup_window_end);
      return {
        title: 'Booking confirmed',
        // The sender's pickup window is listed under the headline.
        sub: pickupWindow && party !== 'recipient'
          ? 'A driver will be assigned before your pickup window.'
          : job.scheduled_pickup_at
            ? `Pickup scheduled for ${formatUAETime(job.scheduled_pickup_at)}. A driver will be assigned shortly.`
            : 'We are assigning a driver to your job.',
      };
    }
  }
}

/** Multi-stop jobs: the stop the driver is on now (first not done). */
export const currentStopOf = (job: Job): TrackStop | null => (job.stops ?? []).find(s => !s.handed_at && !s.skipped_at) ?? null;

/** Headline for multi-stop / round-trip jobs, from the current stop. */
export function stopHeadline(job: Job): { title: string; sub: string } {
  const stops = job.stops ?? [];
  const total = stops.length;
  const cur = currentStopOf(job);
  const round = job.job_kind === 'round_trip';
  if (job.status === 'completed' || !cur) {
    const last = [...stops].reverse().find(s => s.handed_at);
    if (stops.some(s => s.skipped_at && !s.handed_at)) {
      return {
        title: `Job completed at stop ${last?.seq ?? 1}`,
        sub: `Ended early at the client's request; the remaining stops were not needed. Last handover ${formatUAETime(last?.handed_at)}. Your custody certificate is ready.`,
      };
    }
    return {
      title: round ? 'Round trip complete' : 'All stops done',
      sub: `Last handover ${formatUAETime(last?.handed_at)}. Your custody certificate is ready.`,
    };
  }
  const where = shortPlace(cur.address, cur.emirate);
  if (cur.arrived_at) {
    return {
      title: `Driver at stop ${cur.seq} of ${total}`,
      sub: `At ${where}. ${cur.mine ? `${cur.kind === 'pickup' ? 'Hand over the item' : 'Receive the item'} with your code.` : cur.kind === 'pickup' ? 'Collection in progress.' : 'Handover in progress.'}`,
    };
  }
  if (stops.some(s => s.handed_at)) {
    return { title: `On the way to stop ${cur.seq} of ${total}`, sub: `Heading to ${where}${cur.mine ? ' (your stop)' : ''}.` };
  }
  if (!job.driver_id) {
    return { title: 'Booking confirmed', sub: `${total} stops${round ? ', round trip' : ''}. We are assigning a driver to your job.` };
  }
  if (!trackingOpen(job, 1)) {
    return { title: 'Driver assigned', sub: `Live tracking starts ${formatClock(job.tracking_opens_at!)}, an hour before the first pickup.` };
  }
  return { title: 'Driver on the way to stop 1', sub: `Heading to ${where}.` };
}

/** The windows this party cares about: the sender and booker both, the recipient only delivery. */
export function windowLines(job: Job, party: Party): { label: string; value: string }[] {
  const lines = [];
  const pickup = formatWindow(job.pickup_window_start, job.pickup_window_end);
  const delivery = formatWindow(job.delivery_window_start, job.delivery_window_end);
  if (party !== 'recipient' && pickup) lines.push({ label: 'Pickup window', value: pickup });
  if (delivery) lines.push({ label: 'Delivery window', value: delivery });
  return lines;
}

export function ActionButton({ href, icon: Icon, label, sub, primary, disabled }: {
  href?: string; icon: typeof Phone; label: string; sub?: string; primary?: boolean; disabled?: boolean;
}) {
  const cls = `flex items-center gap-3 rounded-2xl px-4 py-3.5 border transition-all active:scale-[0.98] no-underline ${
    disabled
      ? 'bg-slate-50 border-nokael-border text-slate-400 pointer-events-none'
      : primary
        ? 'bg-nokael-primary border-nokael-primary text-white shadow-lg shadow-nokael-primary/15'
        : 'bg-white border-nokael-border text-nokael-primary hover:bg-slate-50'
  }`;
  const target = href?.startsWith('http') ? '_blank' : undefined;
  return (
    <a href={disabled ? undefined : href} target={target} rel={target ? 'noopener noreferrer' : undefined} className={cls} aria-disabled={disabled}>
      <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${primary && !disabled ? 'bg-white/10' : 'bg-nokael-accent-light'}`}>
        <Icon className={`w-4.5 h-4.5 ${primary && !disabled ? 'text-white' : 'text-nokael-accent'}`} />
      </span>
      <span className="flex flex-col min-w-0">
        <span className="text-sm font-semibold leading-tight">{label}</span>
        {sub && <span className={`text-[12px] truncate ${primary && !disabled ? 'text-white/60' : 'text-nokael-text-muted'}`}>{sub}</span>}
      </span>
    </a>
  );
}
