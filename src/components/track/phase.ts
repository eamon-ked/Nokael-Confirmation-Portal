// Which screen the tracking link shows: booked, en route, at the point (code
// on top, map below), delivered, or closed. Decided from the job data only, so
// a refresh always lands on the right screen.
import type { LatLng } from '@/src/lib/route';
import { Job, TrackStop } from '@/src/types';
import { Party, STALE_LOCATION_MS } from './helpers';

export type Phase = 'booked' | 'enroute' | 'at_point' | 'delivered' | 'closed';

export interface PhaseInfo {
  phase: Phase;
  /** One-way: the leg the driver is on. */
  leg: 'pickup' | 'drop' | null;
  /** Multi-stop: the stop the driver is on. */
  stopId: string | null;
  /** That leg's or stop's pin. */
  target: LatLng | null;
  /** This viewer gives a code at that point. */
  hasCode: boolean;
  /** The driver has tapped "arrived" there. */
  arrived: boolean;
  /** Key for the near latch and the one-time vibration (leg or stop id). */
  key: string | null;
}

/** = organizations.settings.geofence default (nokael-concierge-V2/supabase-map-geofence.sql:150,155). */
export const NEAR_M = 300;

export const validPoint = (lat?: number | null, lng?: number | null): LatLng | null =>
  typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)
    ? [lat, lng] : null;

export function metersBetween(a: LatLng, b: LatLng): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

interface Opts {
  party: Party;
  multi: boolean;
  curStop: TrackStop | null;
  myNextStop: TrackStop | null;
  /** The viewer's own code (otp_own), if any. */
  otp: string | null;
  live: boolean;
  hasDriverPos: boolean;
  /** Legs that already reached the code screen; it stays there until handover. */
  nearLatch: Set<string>;
}

export function trackPhase(job: Job, o: Opts): PhaseInfo {
  const none: PhaseInfo = { phase: 'booked', leg: null, stopId: null, target: null, hasCode: false, arrived: false, key: null };
  if (job.status === 'cancelled' || job.status === 'returned') return { ...none, phase: 'closed' };
  if (job.status === 'completed') return { ...none, phase: 'delivered' };

  let info: PhaseInfo;
  if (o.multi) {
    const cur = o.curStop;
    if (!cur) return none;
    const hasCode = o.party === 'booker'
      ? !!cur.otp
      : !!o.otp && !!o.myNextStop && o.myNextStop.id === cur.id;
    info = { ...none, phase: 'enroute', stopId: cur.id, target: validPoint(cur.lat, cur.lng), hasCode, arrived: !!cur.arrived_at, key: cur.id };
  } else {
    const collected = !!(job.driver_pickup_at || job.client_pickup_at);
    const leg = collected ? 'drop' : 'pickup';
    const hasCode = o.party === 'booker'
      ? !!(leg === 'pickup' ? job.otp_pickup : job.otp_delivery)
      : !!o.otp && (leg === 'pickup' ? o.party === 'sender' : o.party === 'recipient');
    info = {
      ...none,
      phase: 'enroute',
      leg,
      target: leg === 'pickup' ? validPoint(job.pickup_lat, job.pickup_lng) : validPoint(job.delivery_lat, job.delivery_lng),
      hasCode,
      arrived: !!(leg === 'pickup' ? job.driver_arrived_pickup_at : job.driver_arrived_delivery_at),
      key: leg,
    };
  }

  if (!job.driver_id) return { ...info, phase: 'booked' };

  if (info.hasCode && info.key) {
    let near = info.arrived || o.nearLatch.has(info.key);
    if (!near && o.hasDriverPos && info.target) {
      const fresh = !!job.driver_updated_at && Date.now() - new Date(job.driver_updated_at).getTime() <= STALE_LOCATION_MS;
      const driver = validPoint(job.driver_lat, job.driver_lng);
      near = fresh && !!driver && metersBetween(driver, info.target) <= NEAR_M;
    }
    if (near) {
      o.nearLatch.add(info.key);
      return { ...info, phase: 'at_point' };
    }
  }

  if (!o.live || !o.hasDriverPos) return { ...info, phase: 'booked' };
  return info;
}
