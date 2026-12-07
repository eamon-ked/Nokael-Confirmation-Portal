import { useState, useEffect, Suspense, lazy } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useLinkSeen } from '@/src/lib/linkSeen';
import { supabase, isSupabaseConfigured } from '@/src/lib/supabase';
import { formatUAETime, formatWindow, isWhatsAppBrowser } from '@/src/lib/utils';
import { Job, Step, STEP_CONFIG, VALID_STEPS } from '@/src/types';
import { isLinkExpired, redirectToBooking } from '@/src/lib/constants';
import { useOrgForToken, orgBrand, orgDispatchNumber } from '@/src/lib/org';

const getContactPhone = (phone: string | null | undefined) => {
  const p = phone || orgDispatchNumber();
  if (!p) return '';
  return p.startsWith('+') ? p : `+${p}`;
};

import { 
  AlertCircle, 
  CheckCircle2, 
  ChevronLeft,
  Clock, 
  MessageSquare, 
  Loader2, 
  QrCode, 
  Key, 
  Users, 
  History, 
  Lock, 
  Eye, 
  EyeOff, 
  WifiOff, 
  Wifi, 
  CloudOff, 
  MapPin, 
  Package,
  Navigation,
  Phone,
  ShieldCheck,
  ChevronRight,
  Info,
  Truck,
  Undo2
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Capacitor, registerPlugin } from '@capacitor/core';
const BackgroundGeolocation = registerPlugin<any>('BackgroundGeolocation');
import { 
  cacheJobData, 
  getCachedJob, 
  removeCachedJob,
  verifyOtpOffline, 
  queueConfirmation, 
  isOnline,
  checkServerReachable,
  setupConnectivityListeners
} from '@/src/lib/offline';
import { syncPendingConfirmations, startAutoSync, stopAutoSync } from '@/src/lib/sync';
import { cacheCurrentPage } from '@/src/lib/serviceWorker';
// Leaflet loads only when a map is shown.
const DriverMap = lazy(() => import('./DriverMap'));
import CustodyTimeline from './CustodyTimeline';

// Lazy load Framer Motion
const MotionDiv = lazy(() => import('motion/react').then(mod => ({ default: mod.motion.div })));

// Helper to calculate distance in meters
function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3;
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const dPhi = ((lat2 - lat1) * Math.PI) / 180;
  const dLambda = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
          Math.cos(phi1) * Math.cos(phi2) *
          Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

interface ViewProps {
  job: Job;
  step: Step;
  config: any;
  online: boolean;
  confirming: boolean;
  partnerOtp: string;
  setPartnerOtp: (val: string) => void;
  handleConfirm: () => void;
  handleReadyUpdate: (field: keyof Job) => void;
  showMyOtp: boolean;
  handleRevealOtp: () => void;
  error: string | null;
  setError: (val: string | null) => void;
  myOtp: string;
}

/** "Pickup window 3:00–5:00 pm" chip; nothing when the job has no window. */
function WindowChip({ label, start, end }: { label: string; start?: string | null; end?: string | null }) {
  const value = formatWindow(start, end);
  if (!value) return null;
  return (
    <p className="inline-flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-1.5 text-sm font-bold text-amber-800">
      <Clock className="w-4 h-4" /> {label} {value}
    </p>
  );
}

function SenderView({ job, step, config, online, handleReadyUpdate, handleRevealOtp, showMyOtp, partnerOtp, setPartnerOtp, handleConfirm, error, myOtp, confirming }: ViewProps) {
  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      <div className="text-center space-y-4 pt-4">
        <h1 className="text-3xl font-black text-nokael-primary tracking-tighter uppercase italic">Authenticate Your Courier</h1>
        <p className="text-nokael-text-muted text-sm font-medium px-4">
          Ask the courier for their 6-digit code and enter it below, or read your pickup code aloud to them.
        </p>
        <WindowChip label="Pickup window" start={job.pickup_window_start} end={job.pickup_window_end} />
      </div>

      <div className="nokael-card !p-8 border-nokael-accent/20 bg-nokael-accent/[0.02] shadow-2xl relative overflow-hidden group">
        <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
          <ShieldCheck className="w-32 h-32 text-nokael-accent" />
        </div>
        <div className="space-y-6 relative z-10">
          <div className="text-center space-y-4">
             <p className="info-label text-nokael-accent !mb-0 font-black tracking-[0.2em]">Your pickup code</p>
             <button
               onClick={handleRevealOtp}
               className="w-full relative flex items-center justify-center py-6 sm:py-8 px-4 rounded-3xl border-2 border-dashed border-nokael-accent/30 bg-white shadow-xl shadow-nokael-accent/5 transition-all active:scale-[0.98] group overflow-hidden"
             >
               {showMyOtp ? (
                 <span className="text-3xl sm:text-5xl md:text-6xl font-black font-mono tracking-[0.15em] sm:tracking-[0.2em] text-nokael-primary select-all drop-shadow-sm pl-[0.15em] sm:pl-[0.2em] break-all">{myOtp}</span>
               ) : (
                 <div className="flex flex-col items-center gap-2 text-nokael-accent">
                   <QrCode className="w-10 h-10 group-hover:scale-110 transition-transform mb-1" />
                   <span className="text-sm font-black uppercase tracking-[0.25em]">Tap to Reveal Signature</span>
                 </div>
               )}
             </button>
             <p className="text-[12px] text-nokael-text-muted font-bold italic">
               {showMyOtp ? 'Read it aloud to the courier at pickup. Never send it by message.' : 'Courier needs this code to log the collection'}
             </p>
          </div>
        </div>
      </div>

      <div className="nokael-card !p-6 border-nokael-border bg-white shadow-xl flex items-center gap-4 relative overflow-hidden group">
        <div className="absolute top-0 right-0 p-2 bg-nokael-primary/5 rounded-bl-xl">
           <ShieldCheck className="w-4 h-4 text-nokael-primary/20" />
        </div>
        <div className="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400 shadow-inner overflow-hidden shrink-0 border-2 border-white">
          <img src="https://images.unsplash.com/photo-1633332755192-727a05c4013d?w=100&h=100&fit=crop" alt="Staff" className="w-full h-full object-cover" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="info-label !mb-0 leading-none text-nokael-primary/40 uppercase text-[9px] tracking-[0.2em]">Authorized Personnel</p>
          <h3 className="text-lg font-[900] text-nokael-primary uppercase tracking-tight truncate leading-tight mt-1">Official Courier</h3>
          <div className="flex items-center gap-1.5 mt-1.5">
             <span className="px-2 py-0.5 bg-nokael-primary/5 text-nokael-primary text-[8px] font-black rounded border border-nokael-primary/10 tracking-widest uppercase">ID: NOK-B-742</span>
             <span className="px-2 py-0.5 bg-nokael-success text-white text-[8px] font-black rounded tracking-widest uppercase shadow-sm">Verified</span>
          </div>
        </div>
        <a href={`tel:${getContactPhone(job.driver_phone)}`} className="w-12 h-12 bg-slate-900 rounded-full flex items-center justify-center text-white hover:bg-nokael-primary transition-all active:scale-95 shadow-lg">
          <Phone className="w-5 h-5 fill-white" />
        </a>
      </div>

      <div className="space-y-6">
        <div className="flex items-center gap-4 px-2">
           <div className="h-px flex-1 bg-slate-200" />
           <span className="text-[10px] font-black text-nokael-primary/30 uppercase tracking-[0.2em] whitespace-nowrap">Verify Courier Identity Code</span>
           <div className="h-px flex-1 bg-slate-200" />
        </div>
        <div className="relative">
          <input 
            type="text" 
            inputMode="numeric"
            placeholder="••••••"
            className={`w-full h-20 sm:h-24 bg-white border-2 rounded-[24px] sm:rounded-[32px] text-2xl sm:text-4xl font-black font-mono tracking-[0.2em] sm:tracking-[0.4em] text-center focus:ring-12 transition-all outline-none shadow-2xl pl-[0.2em] sm:pl-[0.4em]
              ${error ? 'border-red-200 focus:ring-red-50/50 bg-red-50/10' : 'border-nokael-border focus:ring-nokael-primary/5 focus:border-nokael-primary'}`}
            value={partnerOtp}
            onChange={(e) => setPartnerOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
          />
        </div>
        {error && (
          <div className="flex items-center justify-center gap-3 p-4 bg-red-50 border border-red-100 rounded-2xl text-[12px] font-black text-red-600 uppercase tracking-widest animate-in shake duration-300">
            <AlertCircle className="w-4 h-4" />
            {error}
          </div>
        )}
        <button
          className="nokael-button h-20 text-xl font-black uppercase tracking-[0.25em] shadow-[0_20px_40px_-12px_rgba(15,23,42,0.3)] bg-slate-900 text-white rounded-[28px] hover:scale-[1.01] active:scale-[0.99] transition-all"
          onClick={handleConfirm}
          disabled={confirming || partnerOtp.length !== 6}
        >
          {confirming ? <Loader2 className="w-8 h-8 animate-spin" /> : '➔ Dispatch Asset Now'}
        </button>
      </div>

      {!job.sender_ready_at && (
        <button 
          onClick={() => handleReadyUpdate('sender_ready_at')}
          className="w-full flex items-center justify-center gap-3 p-4 bg-nokael-primary/5 hover:bg-nokael-primary/10 text-nokael-primary rounded-2xl text-[11px] font-black uppercase tracking-[0.15em] border border-nokael-primary/10 transition-all"
        >
          <CheckCircle2 className="w-4 h-4" />
          I Have Prepared the Bundle
        </button>
      )}
    </div>
  );
}

function CourierView({ job, step, online, handleReadyUpdate, partnerOtp, setPartnerOtp, handleConfirm, error, confirming, myOtp, showMyOtp, handleRevealOtp }: ViewProps) {
  const isPickup = step === 'driver-pickup';

  // Guard: prevent submission before the client has confirmed their side
  const prereqMet = isPickup ? !!job.client_pickup_at : !!job.driver_pickup_at;
  
  const handleNavigationLaunch = () => {
    const lat = isPickup ? job.pickup_lat : job.delivery_lat;
    const lng = isPickup ? job.pickup_lng : job.delivery_lng;
    const addr = isPickup ? `${job.pickup_location}, ${job.pickup_emirate}` : `${job.delivery_location}, ${job.delivery_emirate}`;
    if (lat && lng) {
      window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, '_blank');
    } else {
      window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}`, '_blank');
    }
  };

  return (
    <div className="h-full flex flex-col justify-between py-4 animate-in fade-in duration-700">
      <div className="space-y-8">
        <div className="flex justify-between items-center bg-slate-900 text-white px-6 py-4 rounded-[28px] shadow-xl">
           <div>
              <span className="text-[10px] font-extrabold text-amber-400 uppercase tracking-widest">Active Task</span>
              <h2 className="text-xl font-black tracking-tight">{isPickup ? 'Collection Protocol' : 'Delivery Workflow'}</h2>
           </div>
           <div className="h-12 w-12 bg-slate-800 rounded-xl flex items-center justify-center border border-slate-700">
              <Package className="w-6 h-6 text-slate-300" />
           </div>
        </div>

        <div className="nokael-card shadow-2xl !p-8 space-y-4 border-nokael-border">
          <div>
            <span className="text-[11px] font-black text-nokael-primary/40 uppercase tracking-[0.2em]">{isPickup ? 'Target Pickup' : 'Target Destination'}</span>
            <h1 className="text-3xl font-black text-nokael-primary mt-1 leading-tight tracking-tighter capitalize">
              {isPickup ? job.pickup_location : job.delivery_location}
            </h1>
            <p className="text-sm font-bold text-nokael-text-muted uppercase mt-1 tracking-wider">
               {isPickup ? job.pickup_emirate : job.delivery_emirate}, UAE
            </p>
            <div className="mt-3">
              {isPickup
                ? <WindowChip label="Pickup window" start={job.pickup_window_start} end={job.pickup_window_end} />
                : <WindowChip label="Delivery window" start={job.delivery_window_start} end={job.delivery_window_end} />}
            </div>
          </div>
          <button 
            onClick={handleNavigationLaunch}
            className="w-full py-5 bg-slate-900 border-2 border-slate-900 text-white font-black rounded-2xl flex items-center justify-center gap-3 transition-all active:scale-[0.98] shadow-lg"
          >
            <Navigation className="w-6 h-6 fill-white" />
            Launch External Navigation
          </button>
        </div>

        <div className="nokael-card !p-8 border-nokael-accent/20 bg-nokael-accent/[0.02] shadow-2xl relative overflow-hidden group">
          <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
            <ShieldCheck className="w-32 h-32 text-nokael-accent" />
          </div>
          <div className="space-y-6 relative z-10">
            <div className="text-center space-y-4">
               <p className="info-label text-nokael-accent !mb-0 font-black tracking-[0.2em]">Your Courier Security Code</p>
               <button
                 onClick={handleRevealOtp}
                 className="w-full relative flex items-center justify-center py-6 sm:py-8 px-4 rounded-3xl border-2 border-dashed border-nokael-accent/30 bg-white shadow-xl shadow-nokael-accent/5 transition-all active:scale-[0.98] group overflow-hidden"
               >
                 {showMyOtp ? (
                   <span className="text-3xl sm:text-5xl md:text-6xl font-black font-mono tracking-[0.15em] sm:tracking-[0.2em] text-nokael-primary select-all drop-shadow-sm pl-[0.15em] sm:pl-[0.2em] break-all">{myOtp}</span>
                 ) : (
                   <div className="flex flex-col items-center gap-2 text-nokael-accent">
                     <QrCode className="w-10 h-10 group-hover:scale-110 transition-transform mb-1" />
                     <span className="text-sm font-black uppercase tracking-[0.25em]">Tap to Reveal Code</span>
                   </div>
                 )}
               </button>
               <p className="text-[12px] text-nokael-text-muted font-bold italic">
                 {showMyOtp ? 'Read it aloud to the client. Never send it by message.' : 'The client needs this code to verify your credentials'}
               </p>
            </div>
          </div>
        </div>

        {/* Prerequisite status banner */}
        {!prereqMet && (
          <div className="bg-amber-50 border-2 border-amber-100 p-5 rounded-3xl flex items-start gap-4 animate-in slide-in-from-bottom duration-500">
            <div className="w-10 h-10 bg-amber-400 rounded-full flex items-center justify-center shrink-0 shadow-lg shadow-amber-400/20">
              <Clock className="w-5 h-5 text-white" />
            </div>
            <div>
              <h4 className="text-amber-900 font-black text-sm uppercase mb-0.5 tracking-tight">
                Awaiting Client Confirmation
              </h4>
              <p className="text-amber-700 text-xs font-bold leading-relaxed">
                {isPickup
                  ? 'The sender must confirm their side before you can close this step. This page updates automatically.'
                  : 'The recipient must open their link before you can close delivery. This page updates automatically.'}
              </p>
            </div>
          </div>
        )}

        {isPickup && job.sender_ready_at && (
          <div className="bg-emerald-50 border-2 border-emerald-100 p-6 rounded-3xl flex items-start gap-4 animate-in slide-in-from-right duration-700">
             <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center shrink-0 shadow-lg shadow-emerald-500/20">
                <CheckCircle2 className="w-5 h-5 text-white" />
             </div>
             <div>
                <h4 className="text-emerald-900 font-black text-sm uppercase mb-0.5 tracking-tight">Client Status: Ready</h4>
                <p className="text-emerald-700 text-xs font-bold leading-relaxed px-1">
                   The sender has verified the package is waiting at the desk. Proceed for handover.
                </p>
             </div>
          </div>
        )}

        <div className="space-y-4">
           <div className="flex items-center gap-3 px-4">
              <ShieldCheck className="w-4 h-4 text-nokael-primary/30" />
              <span className="text-[10px] font-black text-nokael-primary/30 uppercase tracking-[0.2em]">Secure Handshake Protocol</span>
           </div>
           <div className="relative">
              <input 
                type="text" 
                inputMode="numeric"
                placeholder="••••••"
                className={`w-full h-20 sm:h-24 bg-white border-2 rounded-[24px] sm:rounded-[32px] text-2xl sm:text-4xl md:text-5xl font-black font-mono tracking-[0.2em] sm:tracking-[0.4em] text-center focus:ring-12 transition-all outline-none shadow-2xl pl-[0.2em] sm:pl-[0.4em]
                  ${!prereqMet ? 'opacity-40 pointer-events-none' : ''}
                  ${error ? 'border-red-200 focus:ring-red-50/50 bg-red-50/10' : 'border-nokael-border focus:ring-nokael-primary/5 focus:border-nokael-primary'}`}
                value={partnerOtp}
                onChange={(e) => setPartnerOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                disabled={!prereqMet}
              />
           </div>
           {error && (
             <div className="p-4 bg-red-50 border border-red-100 rounded-2xl text-[12px] font-black text-red-600 uppercase tracking-widest text-center animate-in shake">
               {error}
             </div>
           )}
        </div>
      </div>

      <div className="space-y-4 pt-12">
        <div className="grid grid-cols-2 gap-4">
           <a href={`tel:${isPickup ? job.sender_phone : job.recipient_phone}`} className="h-20 bg-white border-2 border-nokael-border text-nokael-primary font-black rounded-[28px] flex flex-col items-center justify-center hover:bg-slate-50 transition-all active:scale-[0.98]">
              <Phone className="w-6 h-6 mb-1" />
              <span className="text-[10px] uppercase tracking-widest">Call Client</span>
           </a>
           <button 
             onClick={() => handleReadyUpdate(isPickup ? 'driver_arrived_pickup_at' : 'driver_arrived_delivery_at')}
             className={`h-20 font-black rounded-[28px] flex flex-col items-center justify-center transition-all active:scale-[0.98] shadow-lg
               ${(isPickup ? job.driver_arrived_pickup_at : job.driver_arrived_delivery_at) ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-nokael-primary border border-slate-200'}`}
           >
              <MapPin className="w-6 h-6 mb-1" />
              <span className="text-[10px] uppercase tracking-widest">{(isPickup ? job.driver_arrived_pickup_at : job.driver_arrived_delivery_at) ? 'Arrived Logged' : 'I Am Here'}</span>
           </button>
        </div>

        {/* Primary confirm button — locked until prereq is met */}
        <button
          className="nokael-button h-24 text-2xl font-black uppercase tracking-[0.2em] shadow-[0_24px_48px_-12px_rgba(5,150,105,0.4)] bg-emerald-600 text-white rounded-[32px] hover:bg-emerald-700 transition-all disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed"
          onClick={handleConfirm}
          disabled={confirming || partnerOtp.length !== 6 || !prereqMet}
        >
          {!prereqMet
            ? <span className="text-lg font-black tracking-wide">Waiting for Client...</span>
            : confirming
              ? <Loader2 className="w-10 h-10 animate-spin" />
              : '➔ Close Protocol Step'
          }
        </button>
      </div>
    </div>
  );
}

function RecipientView({ job, step, config, online, handleReadyUpdate, handleRevealOtp, showMyOtp, partnerOtp, setPartnerOtp, handleConfirm, error, myOtp, confirming }: ViewProps) {
  const [isDriverClose, setIsDriverClose] = useState(false);
  const [distance, setDistance] = useState<number | null>(null);

  useEffect(() => {
    if (job.driver_lat && job.driver_lng && job.delivery_lat && job.delivery_lng) {
      const d = calculateDistance(job.driver_lat, job.driver_lng, job.delivery_lat, job.delivery_lng);
      setDistance(d);
      if (d < 500) setIsDriverClose(true);
    }
  }, [job.driver_lat, job.driver_lng]);

  const arrivalMinutes = distance ? Math.ceil((distance / 500) * 2) + 2 : null;

  return (
    <div className="space-y-6 h-full animate-in fade-in duration-700 flex flex-col">
       <WindowChip label="Delivery window" start={job.delivery_window_start} end={job.delivery_window_end} />
       <div className="flex-1 min-h-[500px] relative rounded-[32px] overflow-hidden border border-nokael-border shadow-2xl group">
          <div className="absolute top-6 left-6 z-10 space-y-3">
             <div className="bg-white/95 backdrop-blur px-5 py-3 rounded-2xl border border-nokael-border shadow-xl flex items-center gap-4 animate-in slide-in-from-left duration-500">
                <div className="relative">
                  <div className="w-3 h-3 bg-red-600 rounded-full animate-ping absolute inset-0" />
                  <div className="w-3 h-3 bg-red-600 rounded-full relative z-10" />
                </div>
                <div>
                   <p className="text-[10px] font-black text-nokael-primary/40 uppercase tracking-widest leading-none mb-1">Satellite Tracking</p>
                   <p className="text-sm font-black text-nokael-primary uppercase tracking-tight">{isDriverClose ? 'Arrived at Destination' : 'Signal Active'}</p>
                </div>
             </div>
             {arrivalMinutes && !isDriverClose && (
               <div className="bg-slate-900 border border-white/10 px-5 py-3 rounded-2xl shadow-xl flex items-center gap-4 animate-in slide-in-from-left duration-700 delay-200">
                  <Clock className="w-5 h-5 text-amber-400" />
                  <div>
                    <p className="text-[10px] font-black text-white/40 uppercase tracking-widest leading-none mb-1">Estimated Entry</p>
                    <p className="text-sm font-black text-white uppercase tracking-tight">{arrivalMinutes} MINS</p>
                  </div>
               </div>
             )}
          </div>
          {!isDriverClose && (
            <div className="absolute bottom-6 right-6 z-10">
               <div className="bg-white shadow-xl rounded-2xl p-4 border border-nokael-border flex items-center gap-3 animate-in bounce duration-1000">
                  <div className="w-10 h-10 bg-nokael-primary/5 rounded-xl flex items-center justify-center">
                    <Navigation className="w-6 h-6 text-nokael-primary" />
                  </div>
                  <div className="pr-4">
                     <p className="text-[10px] font-black text-nokael-primary/40 uppercase tracking-widest">En Route To</p>
                     <p className="text-sm font-black text-nokael-primary uppercase">{job.delivery_location}</p>
                  </div>
               </div>
            </div>
          )}
          <Suspense fallback={<div className="h-[300px] rounded-2xl bg-slate-100 animate-pulse" />}><DriverMap job={job} /></Suspense>
          {isDriverClose && (
            <div className="absolute inset-0 bg-nokael-primary/80 backdrop-blur-md z-20 flex flex-col items-center justify-center text-center p-6 sm:p-12 overflow-y-auto animate-in fade-in duration-1000">
               <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center shadow-2xl mb-4 shrink-0 animate-in zoom-in spin-in-45 duration-1000">
                  <Package className="w-8 h-8 text-nokael-primary" />
               </div>
               <h1 className="text-2xl sm:text-3xl font-black text-white uppercase tracking-tighter mb-1 italic">Courier Has Arrived</h1>
               <p className="text-white/70 text-sm font-medium max-w-sm mb-6 leading-relaxed">
                 Your secure legal courier is in the lobby. You can share your code below with them, or enter their code to close the delivery.
               </p>
               
               <div className="bg-white rounded-[28px] p-6 sm:p-8 w-full max-w-sm shadow-[0_32px_64px_-12px_rgba(0,0,0,0.4)] space-y-6">
                 <div>
                   <p className="info-label text-nokael-primary/40 !mb-2 text-[9px] tracking-widest uppercase">Your Verification Code</p>
                   <div className="text-3xl sm:text-4xl md:text-5xl font-black font-mono tracking-[0.15em] sm:tracking-[0.2em] text-nokael-primary pl-[0.15em] sm:pl-[0.2em] break-all">{myOtp}</div>
                   <p className="text-[10px] text-nokael-text-muted mt-1 font-bold italic">Courier can enter this on their device</p>
                 </div>
                 
                 <div className="relative flex items-center justify-center py-2">
                   <div className="h-px bg-slate-100 w-full" />
                   <span className="absolute bg-white px-3 text-[8px] font-black uppercase tracking-[0.15em] text-nokael-primary/30">OR ENTER COURIER'S CODE</span>
                 </div>

                 <div className="space-y-4">
                   <div className="relative">
                     <input 
                       type="text" 
                       inputMode="numeric"
                       placeholder="••••••"
                       className={`w-full h-16 bg-white border-2 rounded-2xl text-2xl font-black font-mono tracking-[0.3em] text-center focus:ring-8 transition-all outline-none
                         ${error ? 'border-red-200 focus:ring-red-50/50 bg-red-50/10' : 'border-nokael-border focus:ring-nokael-primary/5 focus:border-nokael-primary'}`}
                       value={partnerOtp}
                       onChange={(e) => setPartnerOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                     />
                   </div>
                   {error && (
                     <div className="flex items-center justify-center gap-2 p-3 bg-red-50 border border-red-100 rounded-xl text-[10px] font-black text-red-600 uppercase tracking-widest animate-in shake duration-300">
                       <AlertCircle className="w-3.5 h-3.5" />
                       <span className="truncate">{error}</span>
                     </div>
                   )}
                   <button
                     className="w-full h-14 bg-slate-900 text-white rounded-2xl text-xs font-black uppercase tracking-[0.15em] hover:bg-nokael-primary transition-all flex items-center justify-center"
                     onClick={handleConfirm}
                     disabled={confirming || partnerOtp.length !== 6}
                   >
                     {confirming ? <Loader2 className="w-5 h-5 animate-spin" /> : '➔ Confirm Secure Receipt'}
                   </button>
                 </div>
               </div>

               <button onClick={() => setIsDriverClose(false)} className="mt-6 text-white/40 text-[10px] font-black uppercase tracking-[0.3em] hover:text-white transition-colors">
                  ➔ Show Map Coverage
               </button>
            </div>
          )}
       </div>
       {!isDriverClose && (
         <div className="space-y-6">
           <div className="nokael-card !p-8 border-nokael-border bg-white shadow-xl flex flex-col items-center justify-center gap-6 animate-in slide-in-from-bottom duration-700">
              <div className="flex items-center gap-4 text-nokael-primary/30">
                 <ShieldCheck className="w-6 h-6" />
                 <h3 className="text-sm font-black uppercase tracking-[0.3em]">Secure Receiver Channel</h3>
              </div>
              {showMyOtp ? (
                <div className="space-y-4 text-center w-full">
                   <p className="text-[11px] font-black text-nokael-primary/40 uppercase tracking-widest">Your delivery code</p>
                   <div className="text-3xl sm:text-4xl md:text-5xl font-black font-mono tracking-[0.15em] sm:tracking-[0.25em] text-nokael-primary bg-slate-50 p-4 sm:p-6 rounded-2xl border-2 border-slate-100 pl-[0.15em] sm:pl-[0.25em] overflow-hidden break-all">{myOtp}</div>
                   <p className="text-[10px] font-bold text-red-500 uppercase tracking-widest">Read it aloud. Never send it by message.</p>
                </div>
              ) : (
                <button 
                  onClick={handleRevealOtp}
                  className="w-full flex items-center justify-center gap-3 p-6 bg-slate-50 border-2 border-dashed border-nokael-border rounded-3xl text-nokael-text-muted hover:bg-slate-100 transition-all active:scale-[0.98] group"
                >
                  <Lock className="w-6 h-6 group-hover:scale-110" />
                  <span className="text-sm font-black uppercase tracking-[0.2em]">Reveal Arrival Code</span>
                </button>
              )}
              <p className="text-[11px] text-nokael-text-muted font-bold text-center leading-relaxed">
                 This is your delivery code. Give it to the courier only once you have the package in hand.
              </p>
           </div>

           {/* Direct Courier OTP Verification close-out for Client */}
           <div className="nokael-card !p-8 border-nokael-border bg-white shadow-xl space-y-6 animate-in slide-in-from-bottom duration-700 delay-100">
             <div className="flex items-center justify-between border-b border-slate-100 pb-4">
               <div>
                 <span className="text-[9px] font-black uppercase tracking-[0.25em] text-nokael-primary/30">Direct Verification</span>
                 <h4 className="text-sm font-black text-nokael-primary uppercase tracking-tight mt-0.5">Enter Courier's Secure Code</h4>
               </div>
               <div className="px-2.5 py-1 bg-nokael-accent/10 border border-nokael-accent/15 rounded-full text-[9px] font-black uppercase tracking-widest text-nokael-accent">
                 Receiver Close-Out
               </div>
             </div>
             
             <div className="space-y-4">
               <p className="text-xs text-nokael-text-muted font-bold leading-relaxed">
                 If the courier has handed over the assets physically, ask them for their 6-digit Courier Security Code and enter it below to authorize instant close-out of this delivery.
               </p>
               <div className="relative">
                 <input 
                   type="text" 
                   inputMode="numeric"
                   placeholder="••••••"
                   className={`w-full h-16 sm:h-20 bg-white border-2 rounded-[20px] sm:rounded-[24px] text-2xl sm:text-3xl font-black font-mono tracking-[0.2em] sm:tracking-[0.4em] text-center focus:ring-10 transition-all outline-none shadow-md pl-[0.2em] sm:pl-[0.4em]
                     ${error ? 'border-red-200 focus:ring-red-50/50 bg-red-50/10' : 'border-nokael-border focus:ring-nokael-primary/5 focus:border-nokael-primary'}`}
                   value={partnerOtp}
                   onChange={(e) => setPartnerOtp(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                 />
               </div>
               {error && (
                 <div className="flex items-center justify-center gap-3 p-4 bg-red-50 border border-red-100 rounded-2xl text-[12px] font-black text-red-600 uppercase tracking-widest animate-in shake duration-300">
                   <AlertCircle className="w-4 h-4" />
                   {error}
                 </div>
               )}
               <button
                 className="nokael-button h-16 text-base font-black uppercase tracking-[0.2em] shadow-lg bg-slate-900 text-white rounded-2xl hover:scale-[1.01] active:scale-[0.99] transition-all"
                 onClick={handleConfirm}
                 disabled={confirming || partnerOtp.length !== 6}
               >
                 {confirming ? <Loader2 className="w-6 h-6 animate-spin" /> : '➔ Verify Delivery Receipt'}
               </button>
             </div>
           </div>
         </div>
       )}
       <div className="grid grid-cols-2 gap-4">
          <a href={`tel:${getContactPhone(job.driver_phone)}`} className="h-20 bg-slate-900 border-2 border-slate-900 text-white font-black rounded-[28px] flex items-center justify-center gap-3 shadow-xl transition-all active:scale-[0.98]">
             <Phone className="w-6 h-6" />
             <span className="text-[10px] uppercase tracking-widest">Call Courier</span>
          </a>
          <div className="h-20 bg-white border border-nokael-border rounded-[28px] flex flex-col items-center justify-center text-center px-4">
             <span className="text-[10px] font-black text-nokael-primary/30 uppercase tracking-widest">Recipient Access</span>
             <span className="text-xs font-black text-nokael-primary truncate w-full">{job.recipient_name}</span>
          </div>
       </div>
    </div>
  );
}

// Shown to every role (sender, recipient, driver) when a job was returned or cancelled.
// Deliberately generic: return_reason is internal and may not be exposed by the RPC.
function ClosedJobNotice({ job }: { job: Job }) {
  const returned = job.status === 'returned';
  return (
    <div className="nokael-card text-center space-y-4 py-10">
      <div className="w-14 h-14 bg-amber-500 rounded-2xl flex items-center justify-center mx-auto">
        <Undo2 className="w-7 h-7 text-white" />
      </div>
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold text-nokael-primary">
          {returned ? 'Delivery Not Completed' : 'Job Cancelled'}
        </h1>
        <p className="text-nokael-text-muted text-sm max-w-md mx-auto">
          {returned
            ? 'This package could not be delivered and is being returned. No further confirmation is needed on this link.'
            : 'This job has been cancelled. No further confirmation is needed on this link.'}
        </p>
        <p className="text-nokael-text-muted text-[13px] font-medium">{job.job_ref}</p>
      </div>
      <a href={`https://wa.me/${orgDispatchNumber()}`} className="text-nokael-accent font-medium text-sm underline underline-offset-4">Contact {orgBrand()} Dispatch</a>
    </div>
  );
}

function JobSummary({ job }: { job: Job }) {
  const getDuration = () => {
    if (!job.client_pickup_at || !job.client_delivery_at) return null;
    const start = new Date(job.client_pickup_at);
    const end = new Date(job.client_delivery_at);
    const diffMs = end.getTime() - start.getTime();
    if (diffMs < 0) return 'Verified';
    const diffHrs = Math.floor(diffMs / (1000 * 60 * 60));
    const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    if (diffHrs === 0) return `${diffMins} MIN`;
    if (diffMins === 0) return `${diffHrs} HR`;
    return `${diffHrs} HR ${diffMins} MIN`;
  };
  const duration = getDuration();

  return (
    <Suspense fallback={<div className="min-h-[400px] flex items-center justify-center"><Loader2 className="animate-spin text-nokael-primary" /></div>}>
      <MotionDiv initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-8">
        <div className="nokael-card !p-8 sm:!p-12 border-nokael-success/20 bg-nokael-success/[0.02] text-center space-y-6 shadow-2xl shadow-nokael-success/5">
          <div className="w-20 h-20 bg-nokael-success/10 rounded-full flex items-center justify-center mx-auto ring-8 ring-nokael-success/[0.03]">
            <CheckCircle2 className="w-10 h-10 text-nokael-success" />
          </div>
          <div className="space-y-2">
            <h2 className="text-3xl sm:text-4xl font-black text-nokael-primary italic uppercase tracking-tighter">Mission Accomplished</h2>
            <p className="text-nokael-text-muted text-sm sm:text-base px-4 max-w-lg mx-auto">This Job has been successfully verified, physically delivered, and cryptographically anchored in the system.</p>
          </div>
        </div>

        <div className="nokael-card !p-0 overflow-hidden border-nokael-border shadow-2xl bg-white group">
          <div className="bg-slate-50 px-8 py-6 border-b border-nokael-border flex flex-wrap justify-between items-center gap-4">
            <div className="flex items-center gap-4">
              <div className="flex flex-col">
                <span className="text-[11px] font-black uppercase tracking-[0.2em] text-nokael-primary/60">Official Logistics Record</span>
                <span className="text-sm font-black text-nokael-primary uppercase">Delivery Certificate</span>
              </div>
              {duration && (
                <div className="px-3 py-1 bg-nokael-primary text-white text-[10px] font-black rounded uppercase tracking-widest animate-in zoom-in slide-in-from-left duration-700">
                  {duration} TRANSIT
                </div>
              )}
            </div>
            <div className="flex flex-col items-end">
               <span className="text-[10px] font-black text-nokael-text-muted uppercase tracking-widest">Job Reference</span>
               <span className="text-lg font-black text-nokael-primary uppercase tracking-tight">{job.job_ref}</span>
            </div>
          </div>
          <div className="p-8 sm:p-12 space-y-12">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-12 relative">
              <div className="absolute left-1/2 top-4 bottom-4 w-px bg-slate-100 hidden sm:block" />
              <div className="space-y-2 group/sender">
                <p className="eyebrow">Registered Sender</p>
                <p className="headline-lg !text-xl group-hover/sender:text-nokael-accent transition-colors">{job.sender_name}</p>
                <div className="h-1 w-12 bg-nokael-accent/20 rounded-full" />
              </div>
              <div className="space-y-2 text-left sm:text-right group/recipient">
                <p className="eyebrow">Verified Recipient</p>
                <p className="headline-lg !text-xl group-hover/recipient:text-nokael-success transition-colors">{job.recipient_name}</p>
                <div className="h-1 w-12 bg-nokael-success/20 rounded-full ml-0 sm:ml-auto" />
              </div>
            </div>

            {/* Full Chain of Custody — every real milestone, not just the
                two collection/delivery endpoints */}
            <CustodyTimeline job={job} />
          </div>
          <div className="bg-slate-900 text-white/40 p-6 flex flex-wrap justify-center sm:justify-between items-center gap-4 text-[9px] font-black uppercase tracking-[0.3em]">
             <div className="flex items-center gap-2"><div className="w-1.5 h-1.5 bg-nokael-success rounded-full" />Secure Handover Confirmed</div>
             <div className="flex items-center gap-2"><div className="w-1.5 h-1.5 bg-nokael-success rounded-full" />GPS Timestamp Anchored</div>
             <div className="flex items-center gap-2"><div className="w-1.5 h-1.5 bg-nokael-success rounded-full" />Custody Chain Verified</div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 items-center">
          <a href="https://nokael.com/get-quote" className="nokael-button h-20 text-lg font-black uppercase tracking-[0.2em] flex items-center justify-center gap-4 no-underline bg-nokael-primary shadow-2xl shadow-nokael-primary/20 hover:scale-[1.02] transition-all">
            <QrCode className="w-6 h-6" />
            Initiate New Job
          </a>
          <div className="bg-white rounded-2xl p-6 border border-nokael-border text-center shadow-lg shadow-slate-200/50">
            <div className="flex items-center justify-center gap-3 mb-2">
               <History className="w-4 h-4 text-nokael-primary" />
               <h4 className="text-[11px] font-black uppercase tracking-widest text-nokael-primary">Data Retention Policy</h4>
            </div>
            <p className="text-[10px] leading-relaxed text-nokael-text-muted font-bold uppercase tracking-tight px-4">
              Secure job metadata is archived for 6 months to maintain official chain-of-custody integrity for all participants.
            </p>
          </div>
        </div>
      </MotionDiv>
    </Suspense>
  );
}

// Shown instead of the OTP form for ANY step on a `driver_only` job. These jobs
// skip this portal's OTP handshake entirely on both ends — the driver enters
// both pickup and delivery OTPs in the NDP1 Android app instead, so neither the
// client-pickup/client-delivery views NOR the driver-pickup/driver-delivery
// CourierView apply here. Falls back to a live tracking view (map + status)
// using data that's valid regardless of mode.
function DriverOnlyNotice({ job, step, config }: { job: Job; step: Step; config: any }) {
  const legLabel = step.includes('pickup') ? 'Pickup' : 'Delivery';
  const isDriverViewer = config?.role === 'driver';
  const showLiveMap = !isDriverViewer && (job.status === 'driver_pickup' || job.status === 'driver_delivery');

  return (
    <div className="space-y-8 animate-in fade-in duration-700">
      <div className="nokael-card !p-10 border-nokael-accent/20 bg-nokael-accent/[0.02] shadow-2xl text-center space-y-5 relative overflow-hidden">
        <div className="absolute top-0 right-0 p-4 opacity-5 pointer-events-none">
          <Truck className="w-32 h-32 text-nokael-accent" />
        </div>
        <div className="w-16 h-16 bg-nokael-accent/10 rounded-full flex items-center justify-center mx-auto relative z-10">
          <ShieldCheck className="w-8 h-8 text-nokael-accent" />
        </div>
        <div className="space-y-2 relative z-10">
          <h1 className="text-2xl sm:text-3xl font-black text-nokael-primary uppercase tracking-tighter italic">
            {isDriverViewer ? `Confirm ${legLabel} In The Driver App` : `${legLabel} Confirmed By Driver`}
          </h1>
          <p className="text-nokael-text-muted text-sm max-w-md mx-auto font-medium leading-relaxed">
            {isDriverViewer
              ? 'This job runs in 2-step (driver-only) mode — confirm pickup and delivery from the Nokael Driver app, not this link. No action is needed on this page.'
              : 'This delivery is confirmed directly by the driver — no action needed here. You can still track progress below.'}
          </p>
        </div>
      </div>

      {showLiveMap && (
        <div className="space-y-4 animate-in fade-in duration-700">
          <Suspense fallback={<div className="h-[300px] rounded-2xl bg-slate-100 animate-pulse" />}><DriverMap job={job} /></Suspense>
        </div>
      )}

      <div className="flex items-center justify-center gap-2 text-nokael-primary/30">
        <div className="w-1.5 h-1.5 bg-nokael-primary/30 rounded-full animate-pulse" />
        <span className="text-[10px] font-black uppercase tracking-[0.2em]">Status updates automatically</span>
        <div className="w-1.5 h-1.5 bg-nokael-primary/30 rounded-full animate-pulse" />
      </div>
    </div>
  );
}

function StepCompletedView({ job, step, config }: { job: Job; step: Step; config: any }) {
  const { token } = useParams<{ token: string }>();
  const isPickup = step === 'client-pickup' || step === 'driver-pickup';

  const getCustodian = () => {
    if (job.status === 'completed') {
      return {
        role: 'Verified Recipient',
        name: job.recipient_name,
        phone: job.recipient_phone,
        statusLabel: 'Delivered & Secured',
        statusColor: 'text-emerald-700 bg-emerald-50 border-emerald-200',
        dotColor: 'bg-emerald-500',
        custodyText: 'The package has been successfully delivered and signed for by the recipient. Custody chain is now closed.',
        locationLabel: 'Delivery Site',
        locationValue: `${job.delivery_location}, ${job.delivery_emirate}`,
        timestampLabel: 'Delivery Confirmed',
        timestamp: job.client_delivery_at,
        icon: ShieldCheck,
        iconBg: 'bg-emerald-600',
      };
    }
    if (job.status === 'driver_pickup' || job.status === 'driver_delivery') {
      return {
        role: `${orgBrand()} Courier`,
        name: 'Certified Courier Team',
        phone: job.driver_phone || orgDispatchNumber(),
        statusLabel: 'In Transit',
        statusColor: 'text-blue-700 bg-blue-50 border-blue-200',
        dotColor: 'bg-blue-500',
        custodyText: `The package is in secure possession of our authorized courier, moving under ${orgBrand()} Custody Chain protocol.`,
        locationLabel: 'Headed Towards',
        locationValue: `${job.delivery_location}, ${job.delivery_emirate}`,
        timestampLabel: 'Collection Confirmed',
        timestamp: job.client_pickup_at,
        icon: Truck,
        iconBg: 'bg-slate-900',
      };
    }
    return {
      role: 'Registered Sender',
      name: job.sender_name,
      phone: job.sender_phone,
      statusLabel: 'At Origin',
      statusColor: 'text-slate-700 bg-slate-50 border-slate-200',
      dotColor: 'bg-slate-400',
      custodyText: 'The package remains at the collection point. Courier has not yet departed.',
      locationLabel: 'Origin Point',
      locationValue: `${job.pickup_location}, ${job.pickup_emirate}`,
      timestampLabel: 'Step Logged',
      timestamp: null,
      icon: Users,
      iconBg: 'bg-slate-700',
    };
  };

  const custodian = getCustodian();
  const CustodianIcon = custodian.icon;

  return (
    <Suspense fallback={<div className="min-h-[300px] flex items-center justify-center"><Loader2 className="animate-spin text-nokael-primary" /></div>}>
      <MotionDiv
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, ease: 'easeOut' }}
        className="space-y-6"
      >
        {/* Hero confirmation banner */}
        <div className="nokael-card !p-8 border-emerald-500/20 bg-gradient-to-br from-emerald-500/[0.03] to-transparent text-center space-y-5 shadow-2xl shadow-emerald-500/5 relative overflow-hidden">
          <div className="absolute top-0 right-0 p-6 opacity-[0.04] pointer-events-none">
            <ShieldCheck className="w-40 h-40 text-emerald-600" />
          </div>
          <div className="w-20 h-20 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto ring-8 ring-emerald-500/[0.04] relative z-10">
            <CheckCircle2 className="w-10 h-10 text-emerald-600" />
          </div>
          <div className="space-y-2 relative z-10">
            <h2 className="text-2xl sm:text-3xl font-black text-nokael-primary italic uppercase tracking-tighter">
              {isPickup ? 'Pickup Step Secured' : 'Delivery Step Secured'}
            </h2>
            <p className="text-nokael-text-muted text-sm max-w-sm mx-auto font-medium leading-relaxed">
              Both parties verified. This handover is cryptographically anchored in the {orgBrand()} custody log.
            </p>
          </div>
          {custodian.timestamp && (
            <div className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-full shadow-sm relative z-10">
              <Clock className="w-3.5 h-3.5 text-nokael-primary/50" />
              <span className="text-[11px] font-black text-nokael-primary/60 uppercase tracking-widest">{custodian.timestampLabel}: {formatUAETime(custodian.timestamp)}</span>
            </div>
          )}
        </div>

        {/* Back to Job Hub button for drivers */}
        {(step === 'driver-pickup' || step === 'driver-delivery') && (
          <Link
            to={`/${token}/driver-hub`}
            className="w-full bg-slate-900 text-white font-bold p-5 rounded-[24px] uppercase tracking-wider flex items-center justify-center gap-3 hover:bg-slate-800 transition-all shadow-lg active:scale-[0.98]"
          >
            <ChevronLeft className="w-5 h-5 text-white" />
            <span className="text-sm">Back to Job Hub</span>
          </Link>
        )}

        {/* Live Possession Tracker */}
        <div className="nokael-card !p-0 overflow-hidden border-nokael-border shadow-xl bg-white">
          {/* Header bar */}
          <div className="bg-slate-50 px-7 py-5 border-b border-nokael-border flex flex-wrap justify-between items-center gap-3">
            <div>
              <span className="eyebrow">Real-Time Possession Tracker</span>
              <p className="headline-md mt-0.5">Current Custody Status</p>
            </div>
            <div className={`px-3 py-1.5 border rounded-full text-[11px] font-semibold flex items-center gap-2 ${custodian.statusColor}`}>
              <span className={`w-1.5 h-1.5 rounded-full animate-pulse ${custodian.dotColor}`} />
              {custodian.statusLabel}
            </div>
          </div>

          <div className="p-7 space-y-7">
            {/* Custodian identity block */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5 bg-slate-50/60 p-6 rounded-[24px] border border-slate-100">
              <div className="flex items-center gap-4">
                <div className={`w-14 h-14 ${custodian.iconBg} text-white rounded-2xl flex items-center justify-center shadow-lg shrink-0`}>
                  <CustodianIcon className="w-7 h-7" />
                </div>
                <div>
                  <span className="eyebrow block mb-0.5">Package Held By</span>
                  <h4 className="headline-md leading-none">{custodian.role}</h4>
                  <p className="text-[13px] font-medium text-nokael-text-muted mt-1.5">{custodian.name}</p>
                </div>
              </div>
              {custodian.phone && (
                <a
                  href={`tel:${custodian.phone}`}
                  className="w-full sm:w-auto px-6 py-3 bg-slate-900 text-white rounded-xl text-[13px] font-semibold flex items-center justify-center gap-2 hover:bg-nokael-primary transition-all shadow-md active:scale-95"
                >
                  <Phone className="w-4 h-4 fill-white" />
                  Call Contact
                </a>
              )}
            </div>

            {/* Real Chain of Custody timeline — every node below is an actual
                job timestamp, not a description of the current role */}
            <CustodyTimeline job={job} compact />
          </div>
        </div>

        {/* Live Driver Tracking Map (Only if in transit) */}
        {(job.status === 'driver_pickup' || job.status === 'driver_delivery') && (
          <div className="space-y-4 animate-in fade-in duration-700">
            <div className="flex items-center justify-between px-1">
              <div>
                <span className="eyebrow">Live Dispatch Map</span>
                <p className="headline-md mt-0.5">Track Courier Progress</p>
              </div>
              <div className="px-3 py-1 bg-nokael-accent/10 border border-nokael-accent/15 rounded-full text-[11px] font-semibold text-nokael-accent animate-pulse">
                Live GPS Uplink
              </div>
            </div>
            <Suspense fallback={<div className="h-[300px] rounded-2xl bg-slate-100 animate-pulse" />}><DriverMap job={job} /></Suspense>
          </div>
        )}

        {/* Auto-update notice */}
        <div className="flex items-center justify-center gap-2.5 py-3 text-nokael-primary/30">
          <div className="w-1.5 h-1.5 bg-nokael-primary/30 rounded-full animate-pulse" />
          <span className="text-[10px] font-black uppercase tracking-[0.2em]">Page syncs automatically every 5 seconds</span>
          <div className="w-1.5 h-1.5 bg-nokael-primary/30 rounded-full animate-pulse" />
        </div>
      </MotionDiv>
    </Suspense>
  );
}

function LogisticsDetail({ job }: { job: Job }) {
  const getStatusLabel = (status: string) => {
    const labels: Record<string, string> = {
      'pending': 'Awaiting Driver',
      'client_pickup': 'In Collection',
      'driver_pickup': 'Package with Driver',
      'driver_delivery': 'Arrived/Handover',
      'completed': 'Completed'
    };
    return labels[status] || status;
  };

  return (
    <section className="nokael-card !p-0 overflow-hidden border-nokael-border bg-white shadow-[0_32px_64px_-16px_rgba(0,0,0,0.08)] space-y-0 animate-in fade-in slide-in-from-up-4 duration-1000 group">
       <div className="flex items-center justify-between px-8 py-7 border-b border-nokael-border bg-white">
         <div className="flex items-center gap-4">
           <div className="w-14 h-14 bg-slate-900 text-white rounded-2xl flex items-center justify-center shadow-[0_12px_24px_-8px_rgba(15,23,42,0.4)] group-hover:scale-105 transition-transform duration-500">
             <Package className="w-7 h-7" />
           </div>
           <div>
             <h3 className="headline-md leading-none mb-1">Logistics Detail</h3>
             <p className="text-[13px] font-medium text-nokael-text-muted">{job.job_ref}</p>
           </div>
         </div>
         <div className="flex items-center gap-2.5 px-4 pr-6 py-2.5 bg-[#E6F0F8] rounded-full border border-[#D0E2F0]">
            <div className="w-1.5 h-4 bg-[#7FB5D8] rounded-full shadow-sm" />
            <span className="text-[12px] font-semibold text-[#2C5282] leading-none mb-0.5">{getStatusLabel(job.status)}</span>
         </div>
       </div>
       <div className="p-8 space-y-9">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5 p-6 bg-slate-50/40 rounded-[24px] border border-slate-100/60 flex flex-col justify-center group/card transition-colors hover:bg-slate-50">
              <p className="eyebrow">Manifest Logged</p>
              <div className="flex items-center gap-3">
                <Clock className="w-4 h-4 text-nokael-primary/40 group-hover/card:text-nokael-secondary transition-colors" />
                <p className="headline-md">
                  {formatUAETime(job.created_at)}
                </p>
              </div>
            </div>
            <div className="space-y-1.5 p-6 bg-slate-50/40 rounded-[24px] border border-slate-100/60 flex flex-col justify-center group/card transition-colors hover:bg-slate-50">
              <p className="eyebrow">System Reference Code</p>
              <div className="flex items-center gap-3">
                <Key className="w-4 h-4 text-nokael-primary/40 group-hover/card:text-nokael-accent transition-colors rotate-45" />
                <p className="headline-md">{job.job_ref}</p>
              </div>
            </div>
          </div>

          {/* Real Chain of Custody timeline — actual milestone timestamps
              in place of the old two-point Departure/Destination summary */}
          <div className="px-1">
            <CustodyTimeline job={job} />
          </div>
       </div>
    </section>
  );
}

export default function ConfirmationPage() {
  const { token, step: stepParam } = useParams<{ token: string; step: string }>();
  // The job's company: name, dispatch number, time zone (Nokael until loaded).
  useOrgForToken(token);
  // Client links only (the server ignores driver tokens): lets dispatch see it was opened.
  useLinkSeen(token);
  const step = stepParam as Step;

  const [job, setJob] = useState<Job | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partnerOtp, setPartnerOtp] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);
  const [isLocked, setIsLocked] = useState(false);
  // Shown from the start: clients missed the code behind tap-to-reveal + a 10 s auto-hide.
  const [showMyOtp, setShowMyOtp] = useState(true);
  const [otpRevealTimer, setOtpRevealTimer] = useState<ReturnType<typeof setTimeout> | null>(null);
  const [online, setOnline] = useState(isOnline());
  const [pendingSync, setPendingSync] = useState(false);
  const [offlineVerified, setOfflineVerified] = useState(false);
  // Distinct from `online`: true when this build has no working Supabase
  // credentials. This is a deploy/config problem, not a connectivity one —
  // going "offline" mode won't help, and staff should not be told to check
  // their signal for it.
  const [configError, setConfigError] = useState(!isSupabaseConfigured);

  const config = STEP_CONFIG[step];
  const myOtp = job && config ? (job[config.my_otp_field] as string) : '';

  const isConfirmed = job && config ? job[config.at_field] !== null : false;
  const isPartnerConfirmed = job && config ? job[config.partner_at_field] !== null : false;
  const isHandoverComplete = isConfirmed && isPartnerConfirmed;

  const statusRank: Record<string, number> = { 'pending': 0, 'client_pickup': 1, 'driver_pickup': 2, 'driver_delivery': 3, 'completed': 4 };

  const isStepSurpassed = () => {
    if (!job) return false;
    const currentRank = statusRank[job.status] || 0;
    if (step === 'client-pickup' || step === 'driver-pickup') return currentRank >= statusRank['driver_pickup'];
    if (step === 'driver-delivery' || step === 'client-delivery') return currentRank >= statusRank['completed'];
    return false;
  };

  const isStepCompleted = isHandoverComplete || isStepSurpassed();

  // Location tracking for drivers
  useEffect(() => {
    if (!job || job.status === 'completed' || job.status === 'returned' || job.status === 'cancelled' || !config || config.role !== 'driver' || !online) return;
    let watcherId: string | null = null;
    let fallbackWatchId: number | null = null;

    const updateLocation = async (lat: number, lng: number) => {
      if (!token || typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) return;
      try {
        const { error: rpcErr } = await supabase.rpc('update_job_by_token', { p_token: token, p_updates: { driver_lat: lat, driver_lng: lng } });
        if (rpcErr) {
          console.warn('[Location] Telemetry sync skipped/unauthorized:', rpcErr.message || rpcErr);
          return;
        }
        if (step === 'driver-delivery' && !job.driver_arrived_delivery_at) {
          const distToTarget = calculateDistance(lat, lng, job.delivery_lat || 0, job.delivery_lng || 0);
          if (distToTarget < 500) handleReadyUpdate('driver_arrived_delivery_at');
        }
      } catch (err) { console.warn('Failed to sync location telemetry:', err); }
    };

    const startTracking = async () => {
      if (Capacitor.isNativePlatform()) {
        try {
          watcherId = await BackgroundGeolocation.addWatcher(
            { backgroundMessage: "Syncing your coordinates for the recipient map.", backgroundTitle: "Nokael Driver Trace", requestPermissions: true, stale: false, distanceFilter: 10 },
            (location: any, error: any) => {
              if (error) { if (error.code === "NOT_AUTHORIZED") console.warn('[Location] Permissions denied'); return; }
              if (location && typeof location.latitude === 'number' && typeof location.longitude === 'number') {
                updateLocation(location.latitude, location.longitude);
              }
            }
          );
        } catch (e) { console.error('[Location] Background plugin failed, using fallback:', e); }
      }
      if (!watcherId && navigator.geolocation) {
        fallbackWatchId = navigator.geolocation.watchPosition(
          (position) => updateLocation(position.coords.latitude, position.coords.longitude),
          (err) => {
            if (err.code === 1) {
              console.warn('[Location] Geolocation permission denied by user.');
            } else {
              console.warn('[Location] Geolocation unavailable or timed out:', err.message);
            }
          },
          { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 }
        );
      }
    };
    startTracking();
    return () => {
      if (watcherId) BackgroundGeolocation.removeWatcher({ id: watcherId });
      if (fallbackWatchId !== null) navigator.geolocation.clearWatch(fallbackWatchId);
    };
  }, [job?.id, job?.status, config?.role, online, token, step, job?.driver_arrived_delivery_at, job?.delivery_lat, job?.delivery_lng]);

  function handleRevealOtp() {
    if (otpRevealTimer) clearTimeout(otpRevealTimer);
    setOtpRevealTimer(null);
    setShowMyOtp(true);
  }

  const isValidStep = VALID_STEPS.includes(step);

  useEffect(() => {
    if (!isValidStep || !token) { setLoading(false); return; }
    fetchJob();

    const cleanup = setupConnectivityListeners(
      // Browser says we're back online — confirm it before trusting it,
      // since a flaky captive portal or WebView quirk can fire this event
      // even when the server still isn't reachable.
      () => {
        checkServerReachable().then((reachable) => {
          setOnline(reachable);
          if (reachable) syncPendingConfirmations(true).then(() => fetchJob());
        });
      },
      () => { setOnline(false); }
    );

    // navigator.onLine is known to under-report connectivity in Android
    // WebView/Capacitor, so don't just trust the initial isOnline() read —
    // actively verify once on mount. If it turns out we ARE reachable, this
    // also kicks any confirmations that got stuck queued offline.
    checkServerReachable().then((reachable) => {
      setOnline(reachable);
      if (reachable) syncPendingConfirmations(true).then(() => fetchJob());
    });

    startAutoSync();

    let channel: any = null;
    if (isOnline()) {
      channel = supabase
        .channel('job-updates')
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'jobs' }, () => { if (isOnline()) fetchJob(); })
        .subscribe();
    }

    return () => {
      if (channel) channel.unsubscribe().catch(() => {});
      cleanup();
      stopAutoSync();
    };
  }, [token, step]);

  // A tab opened hours ago and brought back (switching apps, the back-forward
  // cache, back online) refreshes quietly at once.
  useEffect(() => {
    if (!isValidStep || !token) return;
    const quiet = () => {
      if (document.visibilityState !== 'visible' || !isOnline()) return;
      supabase.rpc('get_job_by_token', { p_token: token }).single()
        .then(({ data }) => { if (data) setJob(data as Job); }, () => {});
    };
    window.addEventListener('pageshow', quiet);
    window.addEventListener('focus', quiet);
    document.addEventListener('visibilitychange', quiet);
    return () => {
      window.removeEventListener('pageshow', quiet);
      window.removeEventListener('focus', quiet);
      document.removeEventListener('visibilitychange', quiet);
    };
  }, [token, isValidStep]);

  // Quiet 5-second background poll — catches updates from the other party
  useEffect(() => {
    if (!isValidStep || !token || isStepCompleted || job?.status === 'completed' || !config) return;

    const interval = setInterval(() => {
      if (isOnline() && !confirming) {
        supabase.rpc('get_job_by_token', { p_token: token }).single()
          .then(
            ({ data }) => { if (data) setJob(data as Job); },
            (err) => console.debug('Quiet poll failed:', err)
          );
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [token, isValidStep, isStepCompleted, job?.status, confirming, config]);

  async function fetchJob() {
    try {
      setLoading(true);
      setError(null);
      const actuallyOnline = isOnline();

      if (actuallyOnline) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 10000);
          const { data, error: supabaseError } = await supabase.rpc('get_job_by_token', { p_token: token }).abortSignal(controller.signal).single();
          clearTimeout(timeoutId);

          if (supabaseError) {
            // Expired: the tracking page shows client links a survey + install
            // card, and sends driver links on to booking.
            if (isLinkExpired(supabaseError)) { await removeCachedJob(token!).catch(() => {}); window.location.replace(`/${token}/track`); return; }
            if (supabaseError.code === 'PGRST116') { setError('Security Error: Invalid or expired access link. Please check the link or contact dispatch.'); setLoading(false); return; }
            if (supabaseError.message?.includes('failed to fetch') || supabaseError.message?.includes('NetworkError')) throw new Error('NETWORK_ERROR');
            throw supabaseError;
          }
          if (!data) throw new Error('Failed to fetch job data');

          setJob(data as Job);
          await cacheJobData(token!, step, data, (data as any).partner_otp_hash as string, data[config.my_otp_field] as string);
          cacheCurrentPage().catch(err => console.warn('Page caching failed:', err));

        } catch (fetchError: any) {
          if (fetchError.name === 'AbortError' || fetchError.message === 'NETWORK_ERROR') { setError('Connection Timeout: Signal too weak to reach the security server. Please refresh or move to an open area.'); setLoading(false); return; }

          if (!isSupabaseConfigured) {
            // Not a connectivity problem — every device on this build will
            // fail every request no matter how good the signal is. Don't
            // silently fall into "offline mode", say so plainly.
            setConfigError(true);
            setError('App Configuration Error: This app is not connected to the Nokael server (missing setup). This is not an internet issue — contact support to redeploy.');
            setLoading(false);
            return;
          }

          // Genuine ambiguity here: could be RLS/policy, could be network.
          // Only fall back to offline mode if we can confirm the server is
          // actually unreachable — otherwise we mask real server errors
          // (e.g. permission denied) behind a misleading "you're offline".
          const reachable = await checkServerReachable();
          if (!reachable) {
            const cached = await getCachedJob(token!);
            if (cached) { setJob(cached.job_data as Job); setOnline(false); setError(null); }
            else setError('No internet connection. Please connect to load this page for the first time.');
          } else {
            setError(`Server Error: ${fetchError.message || 'Unable to load this job'}. Your connection is fine — this is a server-side issue, please contact dispatch.`);
          }
        }
      } else {
        const cached = await getCachedJob(token!);
        if (cached) setJob(cached.job_data as Job);
        else setError('No internet connection. Please connect to load this page for the first time.');
      }
    } catch (err) {
      try {
        const cached = await getCachedJob(token!);
        if (cached) { setJob(cached.job_data as Job); setOnline(false); }
        else setError('Unable to load job data. Please try again.');
      } catch { setError(`Something went wrong. Please try again or contact ${orgBrand()} dispatch.`); }
    } finally {
      setLoading(false);
    }
  }

  async function handleReadyUpdate(field: keyof Job) {
    if (!online || confirming || !job) return;
    setConfirming(true);
    setError(null);
    try {
      // "Package ready" goes through mark_package_ready: sender link only, server time
      // (it can start the waiting clock for a driver who arrived early).
      const { error: updateError } = field === 'sender_ready_at'
        ? await supabase.rpc('mark_package_ready', { p_token: token })
        : await supabase.rpc('update_job_by_token', { p_token: token, p_updates: { [field]: new Date().toISOString() } });
      if (updateError) {
        const msg = updateError.message || '';
        if (msg.includes('column') && msg.includes('does not exist')) setError('Database Mismatch: Missing readiness columns. Contact support.');
        else if (msg.includes('policy') || msg.includes('permission')) setError('Security Error: Status update blocked by database rules.');
        else setError(`Update failed: ${updateError.message || 'Unknown error'}`);
        return;
      }
      await fetchJob();
    } catch (err: any) {
      setError(`Status update failed: ${err?.message || 'Connection error'}. Please check your internet and try again.`);
    } finally {
      setConfirming(false);
    }
  }

  async function handleConfirm() {
    if (confirming || partnerOtp.length !== 6) return;
    setConfirming(true);
    setError(null);

    try {
      if (partnerOtp === myOtp) {
        setError(`Security Error: You entered your own code (${myOtp}). You MUST enter the code from the other person's device.`);
        setPartnerOtp('');
        return;
      }

      const position = await new Promise<GeolocationPosition | null>((resolve) => {
        if (!navigator.geolocation) { resolve(null); return; }
        navigator.geolocation.getCurrentPosition((pos) => resolve(pos), () => resolve(null), { timeout: 5000, enableHighAccuracy: true });
      });
      const lat = position?.coords.latitude ?? null;
      const lng = position?.coords.longitude ?? null;

      if (online) {
        // Verification happens entirely server-side in confirm_job_step —
        // the client never has (and should never have) the real partner
        // OTP to compare against locally, since get_job_by_token redacts
        // it. We just submit the code the user typed in.
        try {
          const { data, error: rpcError } = await supabase.rpc('confirm_job_step', {
            p_token: token,
            p_step: config.rpc_step,
            p_otp: partnerOtp,
            p_lat: lat,
            p_lng: lng
          });

          if (rpcError) throw rpcError;
          if (data?.error === 'locked') { setIsLocked(true); }
          else if (data?.error === 'invalid_otp') {
            setError(data?.code_belongs_to === 'recipient' ? "That's the recipient's delivery code. Ask the sender for their pickup code."
              : data?.code_belongs_to === 'sender' ? "That's the sender's pickup code. Ask the recipient for their delivery code."
              : 'Incorrect code. Please double-check with the other person.');
            setPartnerOtp('');
          }
          else if (data?.error === 'step_not_applicable') {
            // Safety net for driver_only jobs: shouldn't normally be reachable since
            // DriverOnlyNotice replaces this form, but covers stale cached pages or
            // a job that changed mode mid-session.
            setError("This step isn't needed for this job — the driver confirms it directly.");
            setPartnerOtp('');
          }
          else if (data?.error) setError(data.error);
          else await fetchJob();

        } catch (rpcError: any) {
          console.error('Network error during confirmation shim:', rpcError);

          // P0001 = Postgres RAISE EXCEPTION — a business logic rejection, not a network issue
          if (rpcError?.code === 'P0001') {
            setError(rpcError.message || 'Step not ready. Please check job status and try again.');
            return;
          }

          if (!isSupabaseConfigured) {
            setConfigError(true);
            setError('App Configuration Error: This device cannot reach the Nokael server (missing setup). Re-entering the code will not help — contact support.');
            return;
          }

          // Only demote to "offline" (and thus the local-queue path) if we
          // can confirm the server is genuinely unreachable. Otherwise a
          // permission/RLS/validation error gets mislabeled as "offline",
          // the OTP gets queued locally instead of rejected with the real
          // reason, and the step silently never completes.
          const reachable = await checkServerReachable();
          if (!reachable) {
            setOnline(false);
            setError('Connection lost. Please check your signal and try again — your code will be saved and submitted automatically once you\'re back online.');
          } else {
            setError(`Server Error: ${rpcError?.message || 'Could not submit confirmation'}. Your connection is fine — please contact dispatch if this persists.`);
          }
          // No recursive retry — user taps the button again when ready
        }
      } else {
        const verification = await verifyOtpOffline(token!, partnerOtp);
        if (!verification.valid) {
          if (verification.error === 'no_cached_data') setError('Cannot verify offline - no cached data. Connect to internet first.');
          else if (verification.error === 'self_verification_blocked') { setError('Security Error: You cannot use your own code. Enter the code from the other person.'); setPartnerOtp(''); }
          else { setError('Incorrect code. Please try again.'); setPartnerOtp(''); }
        } else {
          await queueConfirmation(token!, config.rpc_step, partnerOtp, lat, lng, job?.job_ref);
          setOfflineVerified(true);
          setPendingSync(true);
          setPartnerOtp('');
        }
      }
    } catch (err: any) {
      console.error(err);
      setError(err?.message || 'Failed to confirm. Please check your connection.');
    } finally {
      setConfirming(false);
    }
  }

  // Startup self-test: if this build has no working Supabase credentials,
  // don't even attempt the normal loading/fetch flow — every request would
  // fail anyway, and showing the generic spinner or "check your signal"
  // messaging would send staff chasing a signal problem that doesn't exist.
  if (configError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 text-center px-6">
        <div className="w-16 h-16 bg-red-50 rounded-full flex items-center justify-center">
          <AlertCircle className="w-8 h-8 text-red-500" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-nokael-primary">App Not Configured</h1>
          <p className="text-nokael-text-muted text-sm max-w-md mx-auto">
            This app can't reach the Nokael server because it was deployed without valid
            server credentials. <strong>This is not a signal or internet problem</strong> — reloading
            or moving to a different location will not help. Please contact support so this
            build can be redeployed correctly.
          </p>
        </div>
        <a href={`https://wa.me/${orgDispatchNumber()}`} className="nokael-button bg-[#059669] gap-2 flex items-center">
          <MessageSquare className="w-5 h-5" />WhatsApp Nokael Dispatch
        </a>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <Loader2 className="w-8 h-8 text-nokael-primary animate-spin" />
        <p className="text-nokael-text-muted text-sm font-medium">Verifying security context...</p>
      </div>
    );
  }

  if (isLocked) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-8 text-center px-6">
        <div className="w-20 h-20 bg-red-50 rounded-2xl flex items-center justify-center shadow-inner">
          <Lock className="w-10 h-10 text-red-500" />
        </div>
        <div className="space-y-3">
          <h1 className="text-2xl font-black text-nokael-primary uppercase tracking-tighter italic">SECURITY LOCKOUT</h1>
          <p className="text-nokael-text-muted text-sm leading-relaxed max-w-[300px]">Too many incorrect secure code attempts. For safety, this job has been locked. Please contact our operations team to verify and reset.</p>
        </div>
        <a href={`https://wa.me/${orgDispatchNumber()}`} className="nokael-button bg-[#059669] gap-2 flex items-center">
          <MessageSquare className="w-5 h-5" />WhatsApp Nokael Dispatch
        </a>
      </div>
    );
  }

  if (!isValidStep || !job) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-6 text-center px-6">
        <div className="w-16 h-16 bg-slate-100 rounded-full flex items-center justify-center">
          <AlertCircle className="w-8 h-8 text-slate-400" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-nokael-primary">{error ? 'Unable to Load Job' : 'Invalid Link'}</h1>
          <p className="text-nokael-text-muted text-sm max-w-md mx-auto">{error || 'This link is not valid or has expired.'}</p>
        </div>
        <a href={`https://wa.me/${orgDispatchNumber()}`} className="text-nokael-accent font-bold text-sm underline underline-offset-4">Contact {orgBrand()} Dispatch</a>
      </div>
    );
  }

  const renderRoleView = () => {
    if (job?.status === 'completed') return <JobSummary job={job} />;
    if (job?.status === 'returned' || job?.status === 'cancelled') return <ClosedJobNotice job={job} />;

    // driver_only jobs skip this portal's entire OTP handshake — both the
    // client-pickup/client-delivery legs AND the driver-pickup/driver-delivery
    // legs, since the driver enters both OTPs in the NDP1 app instead. Check
    // this before falling into any of the role-view logic below, regardless of
    // what isStepCompleted says (it's derived from *_at columns that never get
    // set via this portal in driver_only mode, so it can't be trusted here).
    if (job?.confirmation_mode === 'driver_only') {
      return <DriverOnlyNotice job={job!} step={step} config={config} />;
    }

    if (isStepCompleted) return <StepCompletedView job={job} step={step} config={config} />;

    // Own side confirmed — waiting for partner
    if (isConfirmed && !isPartnerConfirmed) {
      return (
        <div className="nokael-card text-center !p-6 sm:!p-10 space-y-6 sm:space-y-8 animate-in fade-in duration-700">
           <div className="w-20 h-20 sm:w-24 sm:h-24 bg-nokael-accent/10 rounded-full flex items-center justify-center mx-auto">
              <History className="w-10 h-10 sm:w-12 sm:h-12 text-nokael-accent animate-[spin_5s_linear_infinite]" />
           </div>
           <div className="space-y-2">
              <h1 className="text-2xl sm:text-3xl font-black text-nokael-primary uppercase tracking-tighter italic">Syncing Handover...</h1>
              <p className="text-nokael-text-muted text-sm sm:text-base font-medium">Wait for the <span className="font-bold text-nokael-accent uppercase">{config.partner_role}</span> to acknowledge your arrival.</p>
           </div>
           <div className="bg-slate-50 rounded-2xl sm:rounded-3xl p-5 sm:p-8 border-2 border-dashed border-slate-200 overflow-hidden">
              <p className="text-[10px] font-black text-nokael-primary/30 uppercase tracking-[0.2em] mb-3 sm:mb-4">Your Verification Code</p>
              <div className="text-3xl sm:text-5xl md:text-6xl font-black font-mono tracking-[0.15em] sm:tracking-[0.25em] text-nokael-primary select-all break-all inline-block pl-[0.15em] sm:pl-[0.25em]">{myOtp}</div>
           </div>
           <div className="flex items-center justify-center gap-2 text-nokael-primary/30">
             <div className="w-1.5 h-1.5 bg-nokael-primary/30 rounded-full animate-pulse" />
             <span className="text-[10px] font-black uppercase tracking-[0.2em]">Checking for updates every 5s</span>
             <div className="w-1.5 h-1.5 bg-nokael-primary/30 rounded-full animate-pulse" />
           </div>
        </div>
      );
    }

    const commonProps = {
      job: job!,
      step,
      config,
      online,
      confirming,
      partnerOtp,
      setPartnerOtp,
      handleConfirm,
      handleReadyUpdate,
      showMyOtp,
      handleRevealOtp,
      error,
      setError,
      myOtp
    };

    if (step === 'client-pickup') return <SenderView {...commonProps} />;
    if (step === 'driver-pickup' || step === 'driver-delivery') return <CourierView {...commonProps} />;
    if (step === 'client-delivery') return <RecipientView {...commonProps} />;
    return <div>Invalid View Selection</div>;
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8 min-h-screen flex flex-col">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {(step === 'driver-pickup' || step === 'driver-delivery') ? (
            <Link 
              to={`/${token}/driver-hub`} 
              className="flex items-center gap-1.5 text-nokael-primary/60 hover:text-nokael-primary transition-all font-medium text-[13px] bg-white px-3 py-1.5 rounded-full border border-nokael-border shadow-sm hover:shadow active:scale-95"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Job Hub</span>
            </Link>
          ) : (
            <>
              <img src="/nokael-logo.jpg" alt="Nokael" className="h-7 sm:h-8 rounded-md border border-slate-800" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} />
              <span className="text-xl sm:text-2xl font-[900] tracking-tighter text-nokael-primary uppercase italic">NOKAEL</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {configError && (
            <span className="flex items-center gap-1 px-2 py-1 bg-red-50 border border-red-200 rounded-full text-[9px] font-black text-red-600 uppercase tracking-widest">
              <AlertCircle className="w-3.5 h-3.5" /> App Not Configured
            </span>
          )}
          {!configError && !online && <WifiOff className="w-4 h-4 text-amber-500" />}
          {pendingSync && <CloudOff className="w-4 h-4 text-blue-500 animate-pulse" />}
          <div className="flex items-center gap-1.5 px-3 py-1 bg-nokael-primary/10 rounded-full border border-nokael-primary/10">
             <div className="w-1.5 h-1.5 bg-nokael-primary rounded-full animate-pulse" />
             <span className="text-[9px] font-black text-nokael-primary tracking-widest uppercase">Live-Link</span>
          </div>
        </div>
      </header>

      <main className="flex-1">{renderRoleView()}</main>

      <footer className="pt-12 mt-12 border-t border-nokael-border space-y-8 pb-12">
        <LogisticsDetail job={job!} />
        <div>
          <a href={`https://wa.me/${orgDispatchNumber()}`} className="w-full bg-white border-2 border-nokael-border p-6 rounded-[32px] text-nokael-primary font-black no-underline flex items-center justify-center gap-4 hover:bg-slate-50 transition-all">
            <MessageSquare className="w-6 h-6" />
            <span className="text-sm uppercase tracking-wider">Contact Response Team</span>
          </a>
        </div>
        <div className="text-center">
          <p className="text-[9px] font-black text-nokael-text-muted/40 uppercase tracking-[0.4em]">Official Nokael Logistics Gateway — Secure Custody Chain</p>
        </div>
      </footer>
    </div>
  );
}