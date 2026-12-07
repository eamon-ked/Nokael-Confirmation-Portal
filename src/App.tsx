import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import ConfirmationPage from './components/ConfirmationPage';
import DriverHub from './components/DriverHub';
import DriverStatusPage from './components/DriverStatusPage';
import TrackPage from './components/TrackPage';
import ClientAppPage from './components/ClientAppPage';
import CertificatePage from './components/CertificatePage';
import BrandedNotice from './components/BrandedNotice';

export default function App() {
  return (
    <BrowserRouter>
      <div className="min-h-screen bg-nokael-bg selection:bg-nokael-neon selection:text-black">
        <Routes>
          {/* Driver Hub — single link, both pickup + delivery for one job */}
          <Route path="/:token/driver-hub" element={<DriverHub />} />

          {/* Client tracking — shared from the dashboard. ?for=recipient switches wording */}
          <Route path="/:token/track" element={<TrackPage />} />

          {/* Driver Status — persistent per-driver link to toggle availability */}
          <Route path="/driver/:driverId/status" element={<DriverStatusPage />} />

          {/* Client app — installable re-booking PWA (long-lived client_app_tokens) */}
          <Route path="/app/:appToken" element={<ClientAppPage />} />

          {/* Delivered job's certificate — never expires (get_certificate) */}
          <Route path="/:token/certificate" element={<CertificatePage />} />

          {/* Main Confirmation Route */}
          <Route path="/:token/:step" element={<ConfirmationPage />} />
          
          {/* Default/Fallback */}
          <Route path="*" element={
            <BrandedNotice
              tone="muted"
              title="Use the link from WhatsApp"
              message="Each delivery has its own secure link. Open the one dispatch sent you on WhatsApp."
            />
          } />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
