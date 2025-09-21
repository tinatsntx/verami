import { Route, Routes, Navigate } from "react-router-dom";

import { IntakeLayout } from "./routes/intake/IntakeLayout";
import { AccountStep } from "./routes/intake/AccountStep";
import { BasicsStep } from "./routes/intake/BasicsStep";
import { LocationAvailabilityStep } from "./routes/intake/LocationAvailabilityStep";
import { PreferencesStep } from "./routes/intake/PreferencesStep";
import { DealbreakersStep } from "./routes/intake/DealbreakersStep";
import { MediaStep } from "./routes/intake/MediaStep";
import { ReviewConsentStep } from "./routes/intake/ReviewConsentStep";

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/intake/account" replace />} />
      <Route path="/intake" element={<IntakeLayout />}>
        <Route index element={<Navigate to="account" replace />} />
        <Route path="account" element={<AccountStep />} />
        <Route path="basics" element={<BasicsStep />} />
        <Route path="location" element={<LocationAvailabilityStep />} />
        <Route path="preferences" element={<PreferencesStep />} />
        <Route path="dealbreakers" element={<DealbreakersStep />} />
        <Route path="media" element={<MediaStep />} />
        <Route path="review" element={<ReviewConsentStep />} />
      </Route>
      <Route path="*" element={<Navigate to="/intake/account" replace />} />
    </Routes>
  );
}