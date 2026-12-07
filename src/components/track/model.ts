// Everything the tracking screens derive from the job, worked out once per
// render in the shell (moved from TrackPage.tsx's render body).
import type { DriverContact } from '@/src/lib/cocPdf';
import { orgBrand } from '@/src/lib/org';
import { formatWindow } from '@/src/lib/utils';
import { openWaitOf, policyLine } from '@/src/lib/waiting';
import { Job, TrackStop, isStopJob } from '@/src/types';
import { Party, STALE_LOCATION_MS, currentStopOf, headline, jobStage, stopHeadline, trackingOpen, windowLines } from './helpers';

export interface TrackView {
  job: Job;
  driver: DriverContact | null;
  party: Party;
  tokenParty: Party | null;
  multi: boolean;
  stops: TrackStop[];
  curStop: TrackStop | null;
  myNextStop: TrackStop | null;
  stage: number;
  isActive: boolean;
  closed: boolean;
  collected: boolean;
  title: string;
  sub: string;
  dispatchMsg: string;
  otp: string | null;
  otpUsedAt: string | null;
  showOtpCard: boolean;
  shareLeg: { place: string; hasPin: boolean } | null;
  windows: { label: string; value: string }[];
  live: boolean;
  hasDriverPos: boolean;
  locationStale: boolean;
  vehicle: string | null;
  driverFirst: string | null;
  waitingNow: ReturnType<typeof openWaitOf>;
  policy: string | null;
}

const hasPoint = (lat?: number | null, lng?: number | null) => lat != null && lng != null && !(lat === 0 && lng === 0);

export function buildView(job: Job, driver: DriverContact | null, party: Party, tokenParty: Party | null): TrackView {
  const multi = isStopJob(job);
  const stops = job.stops ?? [];
  const curStop = multi ? currentStopOf(job) : null;
  const myNextStop = multi ? stops.find(s => s.mine && !s.handed_at && !s.skipped_at) ?? null : null;
  const stage = jobStage(job);
  const isActive = !['completed', 'cancelled', 'returned'].includes(job.status);
  const closed = job.status === 'cancelled' || job.status === 'returned';
  const { title, sub } = multi ? stopHeadline(job) : headline(job, stage, party);

  // The caller's own code is only useful until the handover it guards.
  const otp = job.otp_own?.trim() || null;
  // (Multi-stop: the server sends the code for the viewer's next stop still to
  // be handed over, and none once all of theirs are done.)
  const otpUsedAt = multi ? null : party === 'sender' ? (job.driver_pickup_at || job.client_pickup_at) : (job.client_delivery_at || job.driver_delivery_at);
  const showOtpCard = !!otp && isActive && !otpUsedAt;

  // Which stop this person can pin: theirs, until the driver arrives there.
  const shareLeg: TrackView['shareLeg'] = !isActive || closed ? null
    : multi
      ? myNextStop && !myNextStop.arrived_at ? { place: myNextStop.kind === 'pickup' ? 'pickup' : 'drop-off', hasPin: hasPoint(myNextStop.lat, myNextStop.lng) } : null
      // One-way: only a sender or recipient link (not the general tracking link).
      : !tokenParty || party === 'booker' ? null
      : party === 'sender'
        ? !job.driver_arrived_pickup_at && !job.driver_pickup_at && !job.client_pickup_at ? { place: 'pickup', hasPin: hasPoint(job.pickup_lat, job.pickup_lng) } : null
        : !job.driver_arrived_delivery_at && !job.driver_delivery_at && !job.client_delivery_at ? { place: 'drop-off', hasPin: hasPoint(job.delivery_lat, job.delivery_lng) } : null;

  const windows = isActive || stage === 0
    ? multi
      ? stops.filter(s => s.mine && !s.handed_at && !s.skipped_at && formatWindow(s.window_start, s.window_end))
          .map(s => ({ label: `Stop ${s.seq} window`, value: formatWindow(s.window_start, s.window_end)! }))
      : windowLines(job, party)
    : [];

  const live = trackingOpen(job, stage);
  const vehicle = driver ? [driver.vehicle_make, driver.vehicle_model].filter(Boolean).join(' ') || driver.vehicle_type || null : null;
  return {
    job, driver, party, tokenParty, multi, stops, curStop, myNextStop, stage, isActive, closed,
    collected: !!(job.driver_pickup_at || job.client_pickup_at),
    title, sub,
    dispatchMsg: `Hi ${orgBrand()}, I'm enquiring about job ${job.job_ref}.`,
    otp, otpUsedAt, showOtpCard, shareLeg, windows, live,
    hasDriverPos: live && job.driver_lat != null && job.driver_lng != null,
    locationStale: job.driver_updated_at ? Date.now() - new Date(job.driver_updated_at).getTime() > STALE_LOCATION_MS : true,
    vehicle,
    // First name, capitalised ("eamon" → "Eamon") for buttons and headings.
    driverFirst: ((n?: string) => (n ? n.charAt(0).toUpperCase() + n.slice(1) : null))(driver?.full_name?.trim().split(/\s+/)[0]),
    waitingNow: isActive ? openWaitOf(job) : null,
    policy: policyLine(job.waiting_policy),
  };
}
