import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { PublicLayout } from './layouts/PublicLayout';
import { DashboardLayout } from './layouts/DashboardLayout';
import { ProtectedRoute } from './routes/ProtectedRoute';

import { LandingPage } from './pages/public/LandingPage';
import { AboutPage, HowItWorksPage } from './pages/public/AboutPage';
import { LoginPage } from './pages/auth/LoginPage';
import {
  CredentialPresentationPage,
  DeepLinkEntryPage,
  NotFoundPage,
  ServiceUnavailablePage,
  UnauthorizedPage,
} from './pages/public/StatusPages';

import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminUsersPage } from './pages/admin/AdminUsersPage';
import { AdminCertificatesPage } from './pages/admin/AdminCertificatesPage';
import {
  AdminFailedVerificationsPage,
  AdminVerificationLogsPage,
} from './pages/admin/AdminVerificationLogsPage';
import { AdminNetworkPage } from './pages/admin/AdminNetworkPage';
import { AdminAnalyticsPage, AdminSettingsPage } from './pages/admin/AdminAnalyticsPage';

import { IssuerDashboard } from './pages/issuer/IssuerDashboard';
import { IssuerTemplatesPage } from './pages/issuer/IssuerTemplatesPage';
import { TemplateEditorPage } from './pages/issuer/TemplateEditorPage';
import { IssueCertificatePage } from './pages/issuer/IssueCertificatePage';
import { IssuerCredentialsPage } from './pages/issuer/IssuerCredentialsPage';

import { HolderDashboard } from './pages/holder/HolderDashboard';
import {
  HolderCertificatesPage,
  HolderSharePage,
  HolderSharesPage,
} from './pages/holder/HolderCertificatesPage';

import { VerifierDashboard } from './pages/verifier/VerifierDashboard';
import { VerifierVerifyPage } from './pages/verifier/VerifierVerifyPage';
import { VerifierHistoryPage } from './pages/verifier/VerifierHistoryPage';
import { VerifierRequestsPage } from './pages/verifier/VerifierRequestsPage';

import { ProfilePage } from './pages/common/ProfilePage';
import { NotificationsPage } from './pages/common/NotificationsPage';
import { CredentialDetailsPage } from './pages/common/CredentialDetailsPage';

export default function App() {
  return (
    <Routes>
      {/* Full-viewport split-screen Authentication */}
      <Route path="/login" element={<LoginPage />} />

      {/* Public Portal */}
      <Route element={<PublicLayout />}>
        <Route path="/" element={<LandingPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/present" element={<CredentialPresentationPage />} />
        <Route path="/verify/deep-link" element={<DeepLinkEntryPage />} />
        <Route path="/unauthorized" element={<UnauthorizedPage />} />
        <Route path="/service-unavailable" element={<ServiceUnavailablePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/* Admin Portal */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={['ADMIN']}>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<AdminDashboard />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="roles" element={<AdminUsersPage />} />
        <Route path="certificates" element={<AdminCertificatesPage />} />
        <Route path="certificates/:id" element={<CredentialDetailsPage />} />
        <Route path="verification-logs" element={<AdminVerificationLogsPage />} />
        <Route path="failed-verifications" element={<AdminFailedVerificationsPage />} />
        <Route path="network" element={<AdminNetworkPage />} />
        <Route path="analytics" element={<AdminAnalyticsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      {/* Issuer Portal */}
      <Route
        path="/issuer"
        element={
          <ProtectedRoute allowedRoles={['ISSUER']}>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<IssuerDashboard />} />
        <Route path="templates" element={<IssuerTemplatesPage />} />
        <Route path="templates/new" element={<TemplateEditorPage />} />
        <Route path="templates/:id/edit" element={<TemplateEditorPage />} />
        <Route path="issue" element={<IssueCertificatePage />} />
        <Route path="credentials" element={<IssuerCredentialsPage mode="all" />} />
        <Route path="credentials/:id" element={<CredentialDetailsPage />} />
        <Route path="delivery" element={<IssuerCredentialsPage mode="delivery" />} />
        <Route path="revocation" element={<IssuerCredentialsPage mode="revocation" />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      {/* Student Portal */}
      <Route
        path="/holder"
        element={
          <ProtectedRoute allowedRoles={['HOLDER']}>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<HolderDashboard />} />
        <Route path="certificates" element={<HolderCertificatesPage />} />
        <Route path="certificates/:id" element={<CredentialDetailsPage />} />
        <Route path="share" element={<HolderSharePage />} />
        <Route path="shares" element={<HolderSharesPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      {/* Verifier Portal */}
      <Route
        path="/verifier"
        element={
          <ProtectedRoute allowedRoles={['VERIFIER']}>
            <DashboardLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<VerifierDashboard />} />
        <Route path="verify" element={<VerifierVerifyPage defaultTab="presentation" />} />
        <Route path="scan" element={<VerifierVerifyPage defaultTab="qr" />} />
        <Route path="requests" element={<VerifierRequestsPage />} />
        <Route path="history" element={<VerifierHistoryPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>
    </Routes>
  );
}
