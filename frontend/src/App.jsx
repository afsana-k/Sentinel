import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext';
import { LoadingProvider } from './context/LoadingContext';
import { ToastProvider } from './components/Toast';
import ThemeBackground from './components/ThemeBackground';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';
import CursorGlow from './components/CursorGlow';
import CommandPalette from './components/CommandPalette';
import ClassNotice from './components/ClassNotice';

const Home = lazy(() => import('./pages/Home'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const DeepfakePage = lazy(() => import('./pages/DeepfakePage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const AboutPage = lazy(() => import('./pages/AboutPage'));
const EnterprisePage = lazy(() => import('./pages/EnterprisePage'));
const UrlScannerPage = lazy(() => import('./pages/UrlScannerPage'));
const PhishingPage = lazy(() => import('./pages/PhishingPage'));
const VoiceClonePage = lazy(() => import('./pages/VoiceClonePage'));
const ConverterPage = lazy(() => import('./pages/ConverterPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const UserDetailPage = lazy(() => import('./pages/UserDetailPage'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));

function AppLayout() {
  const location = useLocation();

  const footerPages = ['/', '/about', '/enterprise'];
  const showFooter = footerPages.includes(location.pathname);

  return (
    <>
      <ThemeBackground />
      <CursorGlow />

      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', position: 'relative', zIndex: 1 }}>
        <Navbar />
        <main className="sn-page-scale" style={{ flex: 1 }}>
          <Suspense
            fallback={
              <div style={{ padding: 40, color: 'var(--text-primary)', textAlign: 'center' }}>
                Loading…
              </div>
            }
          >
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/login" element={<Login />} />
              <Route path="/register" element={<Register />} />
              <Route path="/forgot-password" element={<ForgotPassword />} />
              <Route path="/reset-password/:token" element={<ResetPassword />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/enterprise" element={<EnterprisePage />} />
              <Route path="/url" element={<ProtectedRoute><UrlScannerPage /></ProtectedRoute>} />
              <Route path="/phishing" element={<ProtectedRoute><PhishingPage /></ProtectedRoute>} />
              <Route path="/voice" element={<ProtectedRoute><VoiceClonePage /></ProtectedRoute>} />
              <Route path="/convert" element={<ProtectedRoute><ConverterPage /></ProtectedRoute>} />
              <Route path="/deepfake" element={<ProtectedRoute><DeepfakePage /></ProtectedRoute>} />
              <Route path="/history" element={<ProtectedRoute><HistoryPage /></ProtectedRoute>} />
              <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
              <Route path="/admin" element={<ProtectedRoute><AdminPage /></ProtectedRoute>} />
              <Route path="/admin/user/:id" element={<ProtectedRoute><UserDetailPage /></ProtectedRoute>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </main>
        {showFooter && <div className="sn-page-scale"><Footer /></div>}
      </div>

      <CommandPalette />
      {import.meta.env.VITE_CLASS_DEMO === '1' && <ClassNotice />}
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <LoadingProvider>
        <ToastProvider>
          <BrowserRouter>
            <AppLayout />
          </BrowserRouter>
        </ToastProvider>
      </LoadingProvider>
    </ThemeProvider>
  );
}