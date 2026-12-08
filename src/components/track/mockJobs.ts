// DEV ONLY: fake jobs to look at every tracking screen without a live job.
// Loaded by TrackPage through a dynamic import inside `import.meta.env.DEV`,
// so production builds never include it.
//   /mock/track?mock=booked|assigned|booked_open|enroute|near|arrived|collected|drop_near|drop_arrived|delivered|cancelled|stops
//     &party=sender|recipient|booker   &wait=free|warn|grace|charged|early   &tick=1 (driver drives toward the pin, 2 s steps)
import type { LatLng, LiveRoute } from '@/src/lib/route';
import type { DriverContact } from '@/src/lib/cocPdf';
import type { Job, TrackStop, TrackWait } from '@/src/types';
import type { Party } from './helpers';
import { metersBetween } from './phase';

export const MOCK_STATES = ['booked', 'assigned', 'booked_open', 'enroute', 'near', 'arrived', 'collected', 'drop_near', 'drop_arrived', 'delivered', 'cancelled', 'stops'] as const;
export type MockState = typeof MOCK_STATES[number];

const PICKUP: LatLng = [25.0866, 55.1474]; // Dubai Marina
const DROP: LatLng = [25.2116, 55.2797]; // DIFC
const FAR_FROM_PICKUP: LatLng = [25.1180, 55.2005];
const FAR_FROM_DROP: LatLng = [25.1720, 55.2390];

const iso = (minFromNow: number) => new Date(Date.now() + minFromNow * 60000).toISOString();
const lerp = (a: LatLng, b: LatLng, t: number): LatLng => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** A point `m` metres short of `to`, on the line from `from`. */
const short = (from: LatLng, to: LatLng, m: number): LatLng => lerp(to, from, Math.min(1, m / metersBetween(from, to)));

export const MOCK_DRIVER: DriverContact = {
  full_name: 'Ahmed Khan', phone: '+971500000000', vehicle_type: 'car', vehicle_make: 'Toyota', vehicle_model: 'Corolla', vehicle_plate: 'Dubai A 12345',
};

function wait(kind: string | null, leg: 'pickup' | 'dropoff' | 'stop', stopId: string | null = null): TrackWait[] {
  if (!kind) return [];
  const arrived = kind === 'charged' ? -22 : kind === 'early' ? -4 : kind === 'warn' ? -12.8 : kind === 'grace' ? -15.4 : -9;
  return [{
    id: 'w1', leg, seq: 1, stop_id: stopId, arrived_at: iso(arrived),
    clock_start: kind === 'early' ? iso(11) : iso(arrived), ended_at: null, end_reason: null,
    free_min: 15, block_min: 15, block_aed: 25, currency: 'AED', wait_min: null, charge_aed: null, waived: false,
  }];
}

export function makeMock(state: MockState, party: Party, waitKind: string | null, tick: number): Job {
  const base: Job = {
    id: 'mock', job_ref: 'NOK-12345678', source: 'dashboard',
    sender_name: 'Sara Ali', sender_phone: '', recipient_name: 'Omar Haddad', recipient_phone: '',
    pickup_emirate: 'Dubai', pickup_location: 'Marina Gate 1, Dubai Marina',
    delivery_emirate: 'Dubai', delivery_location: 'Gate Village 3, DIFC',
    item_type: 'Documents', urgency: 'Same day', status: 'pending', confirmation_mode: 'driver_only',
    client_pickup_at: null, driver_pickup_at: null, driver_delivery_at: null, client_delivery_at: null,
    pickup_lat: PICKUP[0], pickup_lng: PICKUP[1], delivery_lat: DROP[0], delivery_lng: DROP[1],
    driver_id: null, driver_lat: null, driver_lng: null, driver_updated_at: null,
    pickup_window_start: iso(25), pickup_window_end: iso(55),
    delivery_window_start: iso(60), delivery_window_end: iso(120),
    tracking_opens_at: iso(-35),
    created_at: iso(-180),
    otp_own: party === 'sender' ? '4821' : party === 'recipient' ? '7390' : undefined,
    otp_pickup: party === 'booker' ? '4821' : null,
    otp_delivery: party === 'booker' ? '7390' : null,
    payment: party === 'booker' ? { status: 'due', amount: 375, waiting: 25, paid_amount: 350, currency: 'AED', due_date: new Date(Date.now() + 6 * 864e5).toISOString().slice(0, 10), invoice_number: 'INV-10042', paid_at: null } : null,
    waiting_policy: { enabled: true, free_min: 15, block_min: 15, block_aed: 25, currency: 'AED' },
    job_kind: 'one_way', stops: null, waits: [],
  };
  const withDriver = (pos: LatLng | null, extra: Partial<Job> = {}): Job => ({
    ...base, driver_id: 'd1', status: 'pending',
    driver_lat: pos?.[0] ?? null, driver_lng: pos?.[1] ?? null, driver_updated_at: pos ? iso(-0.3) : null, ...extra,
  });
  const collected = { status: 'driver_pickup' as const, driver_pickup_at: iso(-20), pickup_window_start: iso(-40), pickup_window_end: iso(-10), delivery_window_start: iso(-5), delivery_window_end: iso(30) };
  // The pickup wait, finished: 24 min from the window start → AED 25 (shows in the Waiting time card after pickup).
  const pickupWaited: TrackWait = {
    id: 'w0', leg: 'pickup', seq: 1, stop_id: null, arrived_at: iso(-50), clock_start: iso(-44), ended_at: iso(-20), end_reason: 'handover',
    free_min: 15, block_min: 15, block_aed: 25, currency: 'AED', wait_min: 24, charge_aed: 25, waived: false,
  };
  (collected as Partial<Job>).waits = [pickupWaited];
  // tick=1: drive toward the pin, 8% of the way every 2 s.
  const drive = (from: LatLng, to: LatLng) => (tick > 0 ? lerp(from, to, Math.min(1, tick * 0.08)) : from);

  switch (state) {
    case 'booked': return base;
    case 'assigned': return withDriver(null, { tracking_opens_at: iso(40), pickup_window_start: iso(100), pickup_window_end: iso(130) });
    case 'booked_open': return withDriver(null);
    case 'enroute': return withDriver(drive(FAR_FROM_PICKUP, PICKUP));
    case 'near': return withDriver(short(FAR_FROM_PICKUP, PICKUP, 200));
    case 'arrived': return withDriver(short(FAR_FROM_PICKUP, PICKUP, 20), { driver_arrived_pickup_at: iso(-4), waits: wait(waitKind, 'pickup') });
    case 'collected': return withDriver(drive(FAR_FROM_DROP, DROP), collected);
    case 'drop_near': return withDriver(short(FAR_FROM_DROP, DROP, 220), collected);
    case 'drop_arrived': return withDriver(short(FAR_FROM_DROP, DROP, 15), { ...collected, driver_arrived_delivery_at: iso(-3), waits: [pickupWaited, ...wait(waitKind, 'dropoff')] });
    case 'delivered': return withDriver(DROP, { ...collected, status: 'completed', driver_arrived_delivery_at: iso(-12), driver_delivery_at: iso(-8) });
    case 'cancelled': return { ...base, status: 'cancelled', cancellation_reason: 'Cancelled at the client\'s request.' };
    case 'stops': {
      const stop = (seq: number, kind: 'pickup' | 'drop', at: LatLng, addr: string, mine: boolean, extra: Partial<TrackStop> = {}): TrackStop => ({
        id: `s${seq}`, seq, kind, emirate: 'Dubai', address: addr, lat: at[0], lng: at[1], building: null, company: null,
        item_note: seq === 2 ? 'Blue folder, sign at reception' : null, window_start: iso(seq * 20), window_end: iso(seq * 20 + 30),
        arrived_at: null, handed_at: null, method: null, skipped_at: null, status: 'pending', mine,
        contact_name: mine || party === 'booker' ? 'Contact person' : null, otp: mine || party === 'booker' ? `${seq}${seq}${seq}${seq}` : null, ...extra,
      });
      const S2: LatLng = [25.1972, 55.2744];
      const stops = [
        stop(1, 'pickup', PICKUP, 'Marina Gate 1, Dubai Marina', party === 'sender', { handed_at: iso(-25), arrived_at: iso(-30), status: 'handed' }),
        stop(2, 'drop', S2, 'Burj Daman, DIFC', party === 'recipient'),
        stop(3, 'drop', DROP, 'Gate Village 3, DIFC', false),
      ];
      const mine = stops.find(s => s.mine && !s.handed_at);
      return withDriver(drive(short(PICKUP, S2, 900), S2), {
        status: 'driver_pickup', job_kind: 'multi_stop', stops, otp_own: mine?.otp ?? undefined,
        waits: wait(waitKind, 'stop', 's2'),
      });
    }
  }
}

/** A straight-line stand-in for the Mapbox route (dev has no token), at 30 km/h. */
export function fakeRoute(job: Job, target: LatLng | null): LiveRoute | null {
  const d: LatLng | null = job.driver_lat != null && job.driver_lng != null ? [job.driver_lat, job.driver_lng] : null;
  if (!d || !target) return null;
  const m = metersBetween(d, target) * 1.3;
  const minutes = Math.max(1, Math.round(m / 500));
  const total = metersBetween(job.stops?.length ? [25.0866, 55.1474] : job.driver_pickup_at ? FAR_FROM_DROP : FAR_FROM_PICKUP, target) * 1.3;
  return {
    stop: null, minutes, arriveAt: new Date(Date.now() + minutes * 60000), coords: [d, target],
    loading: false, fetchedAt: 1, remainingM: m, legTotalM: Math.max(total, m),
  };
}
