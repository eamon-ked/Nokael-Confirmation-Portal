import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed } from 'lucide-react';
import { Job, isStopJob } from '../types';
import { nextStop, useLiveRoute, type LatLng, type LiveRoute } from '../lib/route';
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

const driverIcon = L.divIcon({
  html: '<span class="track-driver-dot"><span></span></span>',
  className: '',
  iconSize: [44, 44],
  iconAnchor: [22, 22],
});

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
 * Keeps the view on the driver, the target and the route. Leaflet doesn't
 * notice its box changing size (the map slides and shrinks between screens),
 * so a ResizeObserver tells it, then the view is re-fitted.
 */
function FitView({ points, fitKey, recenter, padLeft }: { points: LatLng[]; fitKey: string; recenter: number; padLeft: number }) {
  const map = useMap();
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const padRef = useRef(padLeft);
  padRef.current = padLeft;
  const fit = useRef(() => {});
  fit.current = () => {
    const pts = pointsRef.current;
    if (!pts.length) return;
    if (pts.length === 1) map.setView(pts[0], Math.max(map.getZoom(), 15), { animate: false });
    else map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [40 + padRef.current, 40], paddingBottomRight: [40, 40], maxZoom: 17, animate: false });
  };

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
      clearTimeout(timer);
      timer = setTimeout(() => fit.current(), 120);
    });
    ro.observe(map.getContainer());
    return () => { ro.disconnect(); clearTimeout(timer); };
  }, [map]);

  useEffect(() => { fit.current(); }, [fitKey, recenter, padLeft]);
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
  /** More round buttons under the re-centre button (the tracking page's Call button). */
  controls?: ReactNode;
}

export default function DriverMap({ job, route: given, target: givenTarget, className = '', padLeft = 0, controls }: DriverMapProps) {
  const standalone = !given;
  const own = useLiveRoute(standalone ? job : null, standalone ? validPoint(job.driver_lat, job.driver_lng) : null, job.driver_updated_at);
  const route = given ?? own;
  const target = givenTarget !== undefined ? givenTarget : (standalone ? nextStop(job)?.target ?? null : null);
  // Drop back to OSM if Mapbox rejects the tiles (bad/expired token), rather than a blank map.
  const [mapboxFailed, setMapboxFailed] = useState(false);
  const [recenter, setRecenter] = useState(0);
  const btnRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (btnRef.current) L.DomEvent.disableClickPropagation(btnRef.current); }, []);

  const driver = validPoint(job.driver_lat, job.driver_lng);
  const pickup = validPoint(job.pickup_lat, job.pickup_lng);
  const delivery = validPoint(job.delivery_lat, job.delivery_lng);
  const multi = isStopJob(job);
  const same = (p: LatLng | null) => !!p && !!target && p[0] === target[0] && p[1] === target[1];

  const [solid, dashed] = useMemo(() => splitTail(route.coords), [route.coords]);
  const points = [driver, target, ...route.coords].filter(Boolean) as LatLng[];
  // Refit on a new route or a new target — not on every fix, which would keep
  // snapping the view back. Without a route the driver dot is followed.
  const fitKey = `${route.fetchedAt ?? (driver ? driver.join(',') : '')}|${target?.join(',') ?? ''}`;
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
            url={`https://api.mapbox.com/styles/v1/mapbox/light-v11/tiles/512/{z}/{x}/{y}{r}?access_token=${MAPBOX_TOKEN}`}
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
        {driver && <Marker position={driver} icon={driverIcon} zIndexOffset={1000} />}

        <FitView points={points} fitKey={fitKey} recenter={recenter} padLeft={padLeft} />
      </MapContainer>

      <div ref={btnRef} className="absolute top-3 right-3 z-[1000] flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setRecenter(n => n + 1)}
          aria-label="Re-centre map"
          className="w-11 h-11 rounded-full bg-white shadow-md border border-nokael-border flex items-center justify-center text-nokael-primary active:scale-95"
        >
          <LocateFixed className="w-5 h-5" />
        </button>
        {controls}
      </div>
      {standalone && route.minutes != null && !route.stop?.arrived && (
        <span className="absolute bottom-3 left-3 z-[1000] h-9 px-3 rounded-full bg-nokael-primary text-white shadow-md text-[12px] font-semibold inline-flex items-center">
          {route.stop?.seq ? `At stop ${route.stop.seq}` : route.stop?.kind === 'delivery' ? 'Arriving' : 'At pickup'} in {route.minutes} min
        </span>
      )}
      {driver && (
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${driver[0]},${driver[1]}`}
          target="_blank"
          rel="noopener noreferrer"
          className="absolute top-3 left-3 z-[1000] h-11 px-4 rounded-full bg-white/95 shadow-md border border-nokael-border text-[12px] font-semibold text-nokael-accent no-underline inline-flex items-center"
        >
          Open in Maps
        </a>
      )}
    </div>
  );
}
