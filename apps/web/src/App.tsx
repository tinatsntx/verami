import { Navigate, Outlet, Route, Routes } from "react-router-dom";

import { SessionProvider } from "./hooks/useSession";
import { AuthSessionProvider } from "./hooks/useAuthSession";
import { IntakeWizardProvider } from "./hooks/useIntakeWizard";
import { AccountStep } from "./routes/intake/AccountStep";
import { BasicsStep } from "./routes/intake/BasicsStep";
import { DealbreakersStep } from "./routes/intake/DealbreakersStep";
import { IntakeLayout } from "./routes/intake/IntakeLayout";
import { LocationAvailabilityStep } from "./routes/intake/LocationAvailabilityStep";
import { MediaStep } from "./routes/intake/MediaStep";
import { PreferencesStep } from "./routes/intake/PreferencesStep";
import { ReviewConsentStep } from "./routes/intake/ReviewConsentStep";
import { RcfaStep } from "./routes/intake/RcfaStep";
import { ChemistryStep } from "./routes/intake/ChemistryStep";
import { ConciergeTurnPage } from "./routes/concierge/ConciergeTurnPage";
import { VerifyPage } from "./routes/auth/VerifyPage";
import { NativeSignInPage } from "./routes/auth/NativeSignInPage";
import { LoginPage } from "./routes/auth/LoginPage";
import { DashboardLayout } from "./routes/dashboard/DashboardLayout";
import { DashboardOverviewPage } from "./routes/dashboard/DashboardOverviewPage";
import { DashboardProfilePage } from "./routes/dashboard/DashboardProfilePage";
import { DashboardMessagesPage } from "./routes/dashboard/DashboardMessagesPage";
import { DashboardMatchesPage } from "./routes/dashboard/DashboardMatchesPage";
import { DashboardVerificationPage } from "./routes/dashboard/DashboardVerificationPage";
import { DashboardPaymentsPage } from "./routes/dashboard/DashboardPaymentsPage";
import { DashboardPrivacyPage } from "./routes/dashboard/DashboardPrivacyPage";
import { DashboardSettingsPage } from "./routes/dashboard/DashboardSettingsPage";
import { PreferencesPage } from "./routes/static/PreferencesPage";
import { PrivacyPage } from "./routes/static/PrivacyPage";
import { SmsConsentPage } from "./routes/static/SmsConsentPage";
import { TermsPage } from "./routes/static/TermsPage";
import { UnsubscribePage } from "./routes/static/UnsubscribePage";
import { SubscribeCancelPage } from "./routes/static/SubscribeCancelPage";
import { SubscribeSuccessPage } from "./routes/static/SubscribeSuccessPage";
import { AdminDeletionConsole } from "./routes/admin/DeletionConsole";
import { MembershipPage } from "./routes/static/MembershipPage";
import { ChemistryMobileRedirectPage } from "./routes/static/ChemistryMobileRedirectPage";
import { SelfieCapturePage } from "./routes/static/SelfieCapturePage";
import { IdAgeCheckPage } from "./routes/static/IdAgeCheckPage";
import { AdminConsole } from "./routes/admin/AdminConsole";
import { OpsPage } from "./routes/admin/OpsPage";
import { ConversationalIntakePage } from "./routes/intake/ConversationalIntakePage";
import { StakesPage } from "./routes/static/StakesPage";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { RequireAuth } from "./components/RequireAuth";
import { RequireLaunchGate } from "./components/RequireLaunchGate";
import { RequireIntakeComplete } from "./components/RequireIntakeComplete";
import { LaunchGatePage } from "./routes/launch/LaunchGatePage";
import { LaunchGuardPage } from "./routes/launch/LaunchGuardPage";
import { WaitlistPage } from "./routes/launch/WaitlistPage";
import { CredentialsPage } from "./routes/settings/Credentials";

export function App() {
  const useConversational =
    typeof import.meta !== "undefined" &&
    typeof (import.meta as any).env !== "undefined" &&
    (import.meta as any).env.VITE_USE_CONVERSATIONAL_INTAKE === "1";

  return (
    <AuthSessionProvider>
      <SessionProvider>
          <AppErrorBoundary>
          <Routes>
            <Route path="/" element={<Navigate to="/launch-gate" replace />} />
            <Route path="/launch-gate" element={<LaunchGatePage />} />
            <Route path="/not-live-here-yet" element={<LaunchGuardPage />} />
            <Route path="/waitlist" element={<WaitlistPage />} />
            <Route path="/native/sign-in" element={<NativeSignInPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/verify" element={<VerifyPage />} />
            <Route element={<RequireAuth />}>
              <Route element={
                <RequireLaunchGate>
                  <IntakeWizardProvider><Outlet /></IntakeWizardProvider>
                </RequireLaunchGate>
              }>
                <Route element={<RequireIntakeComplete />}>
                  <Route path="/dashboard" element={<DashboardLayout />}>
                    <Route index element={<DashboardOverviewPage />} />
                    <Route path="profile" element={<DashboardProfilePage />} />
                    <Route path="messages" element={<DashboardMessagesPage />} />
                    <Route path="matches" element={<DashboardMatchesPage />} />
                    <Route path="stakes" element={<StakesPage />} />
                    <Route path="verification" element={<DashboardVerificationPage />} />
                    <Route path="payments" element={<DashboardPaymentsPage />} />
                    <Route path="privacy" element={<DashboardPrivacyPage />} />
                    <Route path="settings" element={<DashboardSettingsPage />} />
                    <Route path="settings/credentials" element={<CredentialsPage />} />
                  </Route>
                </Route>
                <Route path="/intake" element={<IntakeLayout />}>
                  <Route index element={<Navigate to="account" replace />} />
                  <Route path="account" element={<AccountStep />} />
                  <Route path="basics" element={<BasicsStep />} />
                  <Route path="location" element={<LocationAvailabilityStep />} />
                  <Route path="preferences" element={<PreferencesStep />} />
                  <Route path="dealbreakers" element={<DealbreakersStep />} />
                  <Route path="media" element={<MediaStep />} />
                  <Route path="review" element={<ReviewConsentStep />} />
                  <Route path="rcfa" element={<RcfaStep />} />
                  <Route path="chemistry" element={<ChemistryStep />} />
                  {useConversational && (
                    <Route path="conversational" element={<ConversationalIntakePage />} />
                  )}
                </Route>
                <Route path="/concierge" element={<ConciergeTurnPage />} />
                <Route path="/results" element={<Navigate to="/dashboard/matches" replace />} />
                <Route path="/settings/credentials" element={<Navigate to="/dashboard/settings/credentials" replace />} />
              </Route>
            </Route>
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/sms-consent" element={<SmsConsentPage />} />
            <Route path="/unsubscribe" element={<UnsubscribePage />} />
            <Route path="/preferences" element={<PreferencesPage />} />
            <Route path="/stakes" element={<StakesPage />} />
            <Route path="/subscribe/success" element={<SubscribeSuccessPage />} />
            <Route path="/subscribe/cancel" element={<SubscribeCancelPage />} />
            <Route path="/membership" element={<MembershipPage />} />
            <Route path="/mobile/chemistry-scan" element={<ChemistryMobileRedirectPage />} />
            <Route path="/verify/selfie" element={<SelfieCapturePage />} />
            <Route path="/verify/id-age-check" element={<IdAgeCheckPage />} />
            <Route element={<RequireAuth />}>
              <Route path="/admin" element={<AdminConsole />} />
              <Route path="/admin/ops" element={<OpsPage />} />
            </Route>
            <Route path="/admin/deletion" element={<AdminDeletionConsole />} />
            <Route path="*" element={<Navigate to="/intake/account" replace />} />
          </Routes>
          </AppErrorBoundary>
      </SessionProvider>
    </AuthSessionProvider>
  );
}
