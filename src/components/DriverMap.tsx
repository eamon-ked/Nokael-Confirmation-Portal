import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, Navigation, Route } from 'lucide-react';
import { Job, isStopJob } from '../types';
import { locateOnRoute, nextStop, pathMeters, useLiveRoute, type LatLng, type LiveRoute } from '../lib/route';
import { metersBetween, validPoint } from './track/phase';

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN || '';
const ROUTE_COLOR = '#0369A1'; // nokael-accent
/** The last stretch to the pin is drawn dashed, like a walk to the door. */
const DASHED_TAIL_M = 150;

const pin = (color: string, dim: boolean) => L.divIcon({
  html: `<svg width="30" height="38" viewBox="0 0 30 38" style="opacity:${dim ? 0.4 : 1};filter:drop-shadow(0 3px 4px rgba(15,23,42,.3))"><path d="M15 1C7.3 1 1 7.1 1 14.7 1 24.6 15 37 15 37s14-12.4 14-22.3C29 7.1 22.7 1 15 1z" fill="${color}" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14.5" r="5" fill="#fff"/></svg>`,
  className: '',
  iconSize: [30, 38],
  iconAnchor: [15, 37],
});

// The driver: a top-down car with a soft pulse under it, turned to face the
// way they are driving (nose up until the direction is known). The car is
// turned in place, never redrawn. All Nokael drivers drive cars.
const CAR_SVG = `<svg viewBox="0 0 28 48" width="26" height="44" aria-hidden="true">
  <rect x="2" y="2" width="24" height="44" rx="9" fill="#0f172a" stroke="#fff" stroke-width="2"/>
  <path d="M6 15.5c2.3-2.2 13.7-2.2 16 0l-1.4 6.5c-4.2-1-9-1-13.2 0z" fill="#93c5fd"/>
  <path d="M7.2 35c4.2.9 9.4.9 13.6 0l1.2 4.8c-4.8 1.7-11.2 1.7-16 0z" fill="#93c5fd" opacity=".85"/>
  <rect x="5.2" y="23.5" width="17.6" height="10" rx="2" fill="#1e293b"/>
  <rect x="6" y="3.6" width="4.2" height="2.4" rx="1.2" fill="#fde68a"/>
  <rect x="17.8" y="3.6" width="4.2" height="2.4" rx="1.2" fill="#fde68a"/>
</svg>`;
const driverIcon = L.divIcon({
  html: `<span class="track-driver-dot"><i class="track-driver-dir">${CAR_SVG}</i></span>`,
  className: '',
  iconSize: [52, 52],
  iconAnchor: [26, 26],
});

/** Driving directions from the driver's position to the client's point, in the phone's maps app. */
function directionsUrl(from: LatLng, to: LatLng): string {
  const apple = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document;
  return apple
    ? `https://maps.apple.com/?saddr=${from[0]},${from[1]}&daddr=${to[0]},${to[1]}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&origin=${from[0]},${from[1]}&destination=${to[0]},${to[1]}&travelmode=driving`;
}

/** Compass bearing from a to b, in degrees. */
function bearing(a: LatLng, b: LatLng): number {
  const r = Math.PI / 180;
  const y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r);
  const x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

/** The point `m` metres along a line. */
function along(line: LatLng[], m: number): LatLng {
  for (let i = 1; i < line.length; i++) {
    const seg = metersBetween(line[i - 1], line[i]);
    if (m <= seg) {
      const t = seg ? m / seg : 0;
      return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t];
    }
    m -= seg;
  }
  return line[line.length - 1];
}

/**
 * The driver's marker glides to each new fix (about a second) instead of
 * jumping, like a navigation app, and points the way they are going. When both
 * fixes lie on the road route it glides along the road (round corners), not
 * in a straight line across the blocks.
 */
function DriverMarker({ to, road }: { to: LatLng; road: LatLng[] }) {
  const ref = useRef<L.Marker | null>(null);
  const shown = useRef<LatLng>(to);
  const lastRoad = useRef<LatLng[]>(road); // the route as it was drawn from the previous fix on
  useEffect(() => {
    const m = ref.current;
    const prev = lastRoad.current;
    lastRoad.current = road;
    if (!m) return;
    const from = shown.current;

    // The way from the old fix to the new one: along the road when both are on it.
    let path: LatLng[] = [from, to];
    if (prev.length >= 2 && metersBetween(from, prev[0]) < 60) {
      const hit = locateOnRoute(to, prev);
      if (hit.d < 60) {
        const rest = hit.rest; // the line from the new fix onward
        path = [from, ...prev.slice(1, prev.length - (rest.length - 1)), rest[0]];
      }
    }
    const total = pathMeters(path);

    const turn = (a: LatLng, b: LatLng) => {
      if (metersBetween(a, b) < 3) return;
      const dir = m.getElement()?.querySelector<HTMLElement>('.track-driver-dir');
      if (dir) { dir.style.opacity = '1'; dir.style.transform = `rotate(${bearing(a, b)}deg)`; }
    };
    // Long jumps (a fix after a gap) and reduced motion move at once.
    if (total < 3 || total > 3000 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      turn(from, to);
      shown.current = to;
      m.setLatLng(to);
      return;
    }
    const ms = Math.min(2500, Math.max(800, total * 4));
    const start = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      const p = along(path, total * e);
      turn(shown.current, p);
      shown.current = p;
      m.setLatLng(p);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to[0], to[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Marker ref={ref} position={shown.current} icon={driverIcon} zIndexOffset={1000} />;
}

/** Multi-stop jobs: a numbered pin per stop (grey once handed over). */
const stopIcon = (n: number, kind: 'pickup' | 'drop', done: boolean, dim: boolean) => L.divIcon({
  html: `<div style="width:26px;height:26px;border-radius:9999px;background:${done ? '#94a3b8' : kind === 'pickup' ? '#0f172a' : '#ef4444'};border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);color:#fff;font:700 11px/22px system-ui;text-align:center;opacity:${dim ? 0.45 : 1}">${n}</div>`,
  className: '',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
});

/** Split a route into the solid part and the dashed last DASHED_TAIL_M metres. */
function splitTail(coords: LatLng[]): [LatLng[], LatLng[]] {
  if (coords.length < 2) return [coords, []];
  let m = 0;
  for (let i = coords.length - 1; i > 0; i--) {
    const seg = metersBetween(coords[i - 1], coords[i]);
    if (m + seg >= DASHED_TAIL_M) {
      // The split falls inside this segment: cut it exactly DASHED_TAIL_M from the end.
      const t = seg ? (DASHED_TAIL_M - m) / seg : 0;
      const a = coords[i], b = coords[i - 1];
      const cut: LatLng = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      return [[...coords.slice(0, i), cut], [cut, ...coords.slice(i)]];
    }
    m += seg;
  }
  return [[], coords];
}

/**
 * Follow mode, like a navigation app. Two views: 'route' keeps the driver and
 * their destination in view (zooming in as they get close); 'driver' stays
 * close in on the driver, centred, as they move. The location button switches
 * between them.
 * Panning or zooming by hand stops following, so the client can look around;
 * the re-centre button turns it back on. Leaflet doesn't notice its box
 * changing size (the map slides between screens), so a ResizeObserver tells it.
 */
function FollowView({ points, driver, view, followKey, recenter, padLeft, padTop, following, setFollowing }: {
  points: LatLng[]; driver: LatLng | null; view: 'route' | 'driver'; followKey: string; recenter: number; padLeft: number; padTop: number;
  following: boolean; setFollowing: (f: boolean) => void;
}) {
  const driverRef = useRef(driver);
  driverRef.current = driver;
  const viewRef = useRef(view);
  viewRef.current = view;
  const map = useMap();
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const padRef = useRef(padLeft);
  padRef.current = padLeft;
  const padTopRef = useRef(padTop);
  padTopRef.current = padTop;
  const followRef = useRef(following);
  followRef.current = following;
  const moving = useRef(false); // our own view changes, not the client's
  const fit = useRef((_animate: boolean) => {});
  fit.current = (animate: boolean) => {
    const close = viewRef.current === 'driver' && driverRef.current;
    const pts = close ? [driverRef.current!] : pointsRef.current;
    if (!pts.length) return;
    moving.current = true;
    const opts = { animate, duration: 0.8 };
    // One point (the driver close up, or a lone pin) fits at street level; the panel offset still applies.
    map.fitBounds(L.latLngBounds(pts), {
      ...opts, paddingTopLeft: [48 + padRef.current, 64 + padTopRef.current], paddingBottomRight: [64, 48], maxZoom: 17,
    });
    // Leaflet ends a view change with moveend; animated or not, we are done by then.
    map.once('moveend', () => { setTimeout(() => { moving.current = false; }, 50); });
    if (!animate) setTimeout(() => { moving.current = false; }, 100);
  };

  useEffect(() => {
    // A drag is always the client's finger. A zoom may be ours (fitting the view),
    // so only one that starts while we are not moving the map counts.
    const onDrag = () => { if (followRef.current) { map.stop(); setFollowing(false); } };
    const onZoom = () => { if (!moving.current && followRef.current) setFollowing(false); };
    map.on('dragstart', onDrag);
    map.on('zoomstart', onZoom);
    return () => { map.off('dragstart', onDrag); map.off('zoomstart', onZoom); };
  }, [map, setFollowing]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      clearTimeout(timer);
      timer = setTimeout(() => { if (followRef.current) fit.current(false); }, 120);
    });
    ro.observe(map.getContainer());
    return () => { ro.disconnect(); clearTimeout(timer); };
  }, [map]);

  // Each new fix, route or target while following; the re-centre button always.
  useEffect(() => { if (following) fit.current(true); }, [followKey, padLeft, padTop]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (recenter) fit.current(true); }, [recenter, view]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

interface DriverMapProps {
  job: Job;
  /**
   * From useLiveRoute in the screen, so the sheet and the map agree. Without it
   * (ConfirmationPage) the map looks the route up itself, sits in its own
   * fixed-height card and shows the ETA as a chip.
   */
  route?: LiveRoute;
  /** The pin this screen is about (pickup, drop-off or a stop). */
  target?: LatLng | null;
  className?: string;
  /** Pixels on the left covered by a floating panel (desktop): fit the route beside it. */
  padLeft?: number;
  /**
   * A "Driver's route to …" button: driving directions from the driver's GPS
   * position (as at the tap) to the client's handover point, in Apple Maps on
   * iPhone/iPad and Google Maps elsewhere.
   */
  directions?: { label: string; to: LatLng } | null;
  /** Pixels at the top covered by a floating panel (the code screen): buttons and fit go below it. */
  insetTop?: number;
  /** More round buttons under the re-centre button (the tracking page's Call button). */
  controls?: ReactNode;
}

export default function DriverMap({ job, route: given, target: givenTarget, className = '', padLeft = 0, insetTop = 0, controls, directions }: DriverMapProps) {
  const standalone = !given;
  const own = useLiveRoute(standalone ? job : null, standalone ? validPoint(job.driver_lat, job.driver_lng) : null, job.driver_updated_at);
  const route = given ?? own;
  const target = givenTarget !== undefined ? givenTarget : (standalone ? nextStop(job)?.target ?? null : null);
  // Drop back to OSM if Mapbox rejects the tiles (bad/expired token), rather than a blank map.
  const [mapboxFailed, setMapboxFailed] = useState(false);
  const [recenter, setRecenter] = useState(0);
  const [following, setFollowing] = useState(true);
  // What the location button does next: first tap close in on the driver, next tap the whole route.
  const [view, setView] = useState<'route' | 'driver'>('route');
  const nextView: 'route' | 'driver' = following && view === 'driver' ? 'route' : 'driver';
  const btnRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (btnRef.current) L.DomEvent.disableClickPropagation(btnRef.current); }, []);

  const driver = validPoint(job.driver_lat, job.driver_lng);
  const pickup = validPoint(job.pickup_lat, job.pickup_lng);
  const delivery = validPoint(job.delivery_lat, job.delivery_lng);
  const multi = isStopJob(job);
  const same = (p: LatLng | null) => !!p && !!target && p[0] === target[0] && p[1] === target[1];

  const [solid, dashed] = useMemo(() => splitTail(route.coords), [route.coords]);
  // In view: the driver, where they are heading, and the road left between them.
  const points = [driver, target, ...route.coords].filter(Boolean) as LatLng[];
  const followKey = `${driver?.join(',') ?? ''}|${target?.join(',') ?? ''}|${route.fetchedAt ?? ''}`;
  const center: LatLng = driver || target || pickup || [25.2048, 55.2708];

  return (
    <div className={standalone
      ? `relative w-full h-[300px] sm:h-[400px] rounded-2xl overflow-hidden border border-nokael-border shadow-sm bg-slate-100 ${className}`
      : `relative w-full h-full bg-slate-100 ${className}`}>
      <MapContainer center={center} zoom={14} style={{ height: '100%', width: '100%' }} zoomControl={false} attributionControl={false}>
        {/* OSM's standard tiles label places in the local language (Arabic in the UAE);
            the portal is English, so use Mapbox and fall back to OSM without a working token. */}
        {MAPBOX_TOKEN && !mapboxFailed ? (
          <TileLayer
            key="tiles-mapbox"
            eventHandlers={{ tileerror: () => setMapboxFailed(true) }}
            // Mapbox's navigation style: English labels, clear roads and junctions.
            url={`https://api.mapbox.com/styles/v1/mapbox/navigation-day-v1/tiles/512/{z}/{x}/{y}{r}?access_token=${MAPBOX_TOKEN}`}
            tileSize={512}
            zoomOffset={-1}
          />
        ) : (
          <TileLayer key="tiles-osm" url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        )}

        {solid.length > 1 && (
          <Polyline positions={solid} pathOptions={{ color: ROUTE_COLOR, weight: 5, opacity: 0.9, lineJoin: 'round', lineCap: 'round' }} />
        )}
        {dashed.length > 1 && (
          <Polyline positions={dashed} pathOptions={{ color: ROUTE_COLOR, weight: 5, opacity: 0.9, dashArray: '2 8', lineCap: 'round' }} />
        )}

        {!multi && pickup && <Marker position={pickup} icon={pin('#0f172a', !!target && !same(pickup))} />}
        {!multi && delivery && <Marker position={delivery} icon={pin('#ef4444', !!target && !same(delivery))} />}
        {multi && job.stops!.filter(s => validPoint(s.lat, s.lng)).map(s => (
          <Marker key={s.id} position={[s.lat!, s.lng!]} icon={stopIcon(s.seq, s.kind, !!s.handed_at, !!target && !same([s.lat!, s.lng!]))} />
        ))}
        {driver && <DriverMarker to={driver} road={route.coords} />}

        <FollowView points={points} driver={driver} view={view} followKey={followKey} recenter={recenter} padLeft={padLeft} padTop={insetTop} following={following} setFollowing={setFollowing} />
      </MapContainer>

      <div ref={btnRef} className="absolute right-3 z-[1000] flex flex-col gap-2 transition-[top] duration-300" style={{ top: insetTop + 12 }}>
        <button
          type="button"
          onClick={() => { setView(driver ? nextView : 'route'); setFollowing(true); setRecenter(n => n + 1); }}
          aria-label={nextView === 'driver' && driver ? 'Zoom in on the driver' : 'Show the whole route'}
          title={nextView === 'driver' && driver ? 'Zoom in on the driver' : 'Show the whole route'}
          className={`w-11 h-11 rounded-full shadow-md border flex items-center justify-center active:scale-95 ${
            following ? 'bg-white border-nokael-border text-nokael-accent' : 'bg-nokael-accent border-nokael-accent text-white'}`}
        >
          {nextView === 'driver' || !driver ? <LocateFixed className="w-5 h-5" /> : <Route className="w-5 h-5" />}
        </button>
        {controls}
      </div>
      {standalone && route.minutes != null && !route.stop?.arrived && (
        <span className="absolute bottom-3 left-3 z-[1000] h-9 px-3 rounded-full bg-nokael-primary text-white shadow-md text-[12px] font-semibold inline-flex items-center">
          {route.stop?.seq ? `At stop ${route.stop.seq}` : route.stop?.kind === 'delivery' ? 'Arriving' : 'At pickup'} in {route.minutes} min
        </span>
      )}
      {directions && driver ? (
        <a
          href={directionsUrl(driver, directions.to)}
          target="_blank"
          rel="noopener noreferrer"
          style={{ top: insetTop + 12 }}
          className="absolute left-3 z-[1000] transition-[top] duration-300 h-11 pl-3 pr-4 gap-1.5 rounded-full bg-white/95 shadow-md border border-nokael-border text-[13px] font-semibold text-nokael-accent no-underline inline-flex items-center"
        >
          <Navigation className="w-4 h-4" /> {directions.label}
        </a>
      ) : standalone && driver && (
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${driver[0]},${driver[1]}`}
          target="_blank"
          rel="noopener noreferrer"
          style={{ top: insetTop + 12 }}
          className="absolute left-3 z-[1000] transition-[top] duration-300 h-11 px-4 rounded-full bg-white/95 shadow-md border border-nokael-border text-[12px] font-semibold text-nokael-accent no-underline inline-flex items-center"
        >
          Open in Maps
        </a>
      )}
    </div>
  );
}
