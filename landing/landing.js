(() => {
  const INTAKE_APP_URL = "https://intake.verami.app";
  const WAITLIST_URL = `${INTAKE_APP_URL}/waitlist?src=landing&source=landing`;
  const API_BASE_URL = "https://api.verami.app";
  const DEFAULT_CTA_URL = `${INTAKE_APP_URL}/launch-gate?src=landing`;
  const DEBUG = false;

  const ctaLinks = Array.from(document.querySelectorAll("[data-launch-cta]"));
  ctaLinks.forEach((link) => {
    if (link instanceof HTMLAnchorElement) {
      link.setAttribute("href", DEFAULT_CTA_URL);
    }
  });

  const modal = document.getElementById("launch-gate-modal");
  if (!modal) {
    return;
  }

  const steps = Array.from(modal.querySelectorAll("[data-step]"));
  const stepMessage = document.getElementById("gate-message");
  const waitlistMessage = document.getElementById("gate-waitlist-message");
  const useLocationButton = document.getElementById("gate-use-location");
  const zipInput = document.getElementById("gate-zip");
  const zipSubmitButton = document.getElementById("gate-zip-submit");
  const waitlistLink = document.getElementById("gate-waitlist-link");
  const waitlistForm = document.getElementById("gate-waitlist-form");
  const waitlistEmail = document.getElementById("gate-waitlist-email");
  const waitlistPhone = document.getElementById("gate-waitlist-phone");
  const backButton = document.getElementById("gate-back");
  const inviteSection = document.getElementById("gate-invite-section");
  const inviteInput = document.getElementById("gate-invite");
  const inviteSubmitButton = document.getElementById("gate-invite-submit");
  const inviteMessage = document.getElementById("gate-invite-message");

  let lastGeo = {
    lat: null,
    lng: null,
    accuracyMeters: null,
    zip: null
  };
  let lastDecision = null;
  let launchMode = null;
  let inviteRequired = false;
  let inviteValid = false;
  let inviteToken = "";
  let statusLoaded = false;
  const TEXAS_ADMISSION_REASON_CODES = new Set([
    "GPS_IN_TEXAS",
    "GPS_IN_TEXAS_COARSE",
    "IP_IN_TEXAS",
    "IP_IN_TEXAS_COARSE",
    "IP_STATE_IN_TEXAS_COARSE",
    "STATE_IN_TEXAS",
    "STATE_IN_TEXAS_COARSE",
    "ZIP_IN_TEXAS"
  ]);

  function hasTexasAdmissionReason(decision) {
    if (!decision || !Array.isArray(decision.reasonCodes)) {
      return false;
    }
    return decision.reasonCodes.some((code) =>
      TEXAS_ADMISSION_REASON_CODES.has(typeof code === "string" ? code.trim().toUpperCase() : "")
    );
  }

  function track(event, payload) {
    if (typeof window !== "undefined" && typeof window.veramiTrack === "function") {
      window.veramiTrack(event, payload || {});
      return;
    }
    if (DEBUG) {
      console.debug("[landing]", event, payload || {});
    }
  }

  function setStep(stepName) {
    steps.forEach((step) => {
      step.hidden = step.getAttribute("data-step") !== stepName;
    });
  }

  function setMessage(element, message, isError) {
    if (!element) {
      return;
    }
    element.textContent = message || "";
    if (isError) {
      element.classList.add("error");
    } else {
      element.classList.remove("error");
    }
  }

  function setInviteVisible(show) {
    if (!inviteSection) {
      return;
    }
    inviteSection.hidden = !show;
  }

  function setInviteMessage(message, isError) {
    setMessage(inviteMessage, message, isError);
  }

  async function loadLaunchStatus() {
    if (statusLoaded) {
      return;
    }
    statusLoaded = true;
    try {
      const response = await fetch(`${API_BASE_URL}/v1/launch/status?region=texas`);
      if (!response.ok) {
        return;
      }
      const data = await response.json();
      launchMode = data && data.mode ? data.mode : null;
      inviteRequired = Boolean(data && data.inviteRequired);
      setInviteVisible(inviteRequired);
      if (launchMode === "WAITLIST_ONLY") {
        showWaitlist("We're in waitlist-only mode right now. Join the waitlist below.");
      }
    } catch (error) {
      if (DEBUG) {
        console.debug("[landing] launch status failed", error);
      }
    }
  }

  function openModal() {
    lastGeo = {
      lat: null,
      lng: null,
      accuracyMeters: null,
      zip: null
    };
    lastDecision = null;
    inviteValid = false;
    inviteToken = "";
    setStep("check");
    setMessage(stepMessage, "");
    setMessage(waitlistMessage, "");
    setInviteMessage("");
    setInviteVisible(inviteRequired);
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
    void loadLaunchStatus();
  }

  function closeModal() {
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("no-scroll");
  }

  function setBusy(isBusy) {
    if (useLocationButton) {
      useLocationButton.disabled = isBusy;
    }
    if (zipSubmitButton) {
      zipSubmitButton.disabled = isBusy;
    }
    if (inviteSubmitButton) {
      inviteSubmitButton.disabled = isBusy;
    }
  }

  async function postJson(url, payload) {
    return fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload),
      credentials: "omit"
    });
  }

  function showWaitlist(reason) {
    setStep("waitlist");
    setMessage(waitlistMessage, reason || "", false);
  }

  function buildLaunchGateUrl(gateParam, coarseState) {
    const params = new URLSearchParams({
      src: "landing",
      gate: gateParam
    });

    if (inviteValid && inviteToken) {
      params.set("invite", inviteToken);
    }

    // Carry only the coarse, server-issued state signal into the app. Raw GPS
    // coordinates should not live in URLs or auth callbacks.
    if (coarseState === "TX" || hasTexasAdmissionReason(lastDecision)) {
      params.set("state", "TX");
    }

    if (typeof lastGeo.zip === "string" && /^[0-9]{5}$/.test(lastGeo.zip)) {
      params.set("zip", lastGeo.zip);
    }

    return `${INTAKE_APP_URL}/launch-gate?${params.toString()}`;
  }

  function isTexasEligibleWaitlistResponse(data) {
    if (!data || typeof data !== "object") {
      return false;
    }
    const response = data;
    const error = response.error && typeof response.error === "object" ? response.error : response;
    const details = error.details && typeof error.details === "object" ? error.details : response.details;
    const code = typeof error.code === "string" ? error.code.trim().toUpperCase() : "";
    const reason = typeof error.reason === "string"
      ? error.reason.trim().toUpperCase()
      : details && typeof details.reason === "string"
        ? details.reason.trim().toUpperCase()
        : "";
    const nextStep = typeof response.recommendedNextStep === "string"
      ? response.recommendedNextStep.trim().toUpperCase()
      : details && typeof details.recommendedNextStep === "string"
        ? details.recommendedNextStep.trim().toUpperCase()
        : "";
    return Boolean(
      response.allowed === true ||
      (details && details.allowed === true) ||
      nextStep === "CONTINUE" ||
      reason === "TEXAS_ELIGIBLE" ||
      code === "TEXAS_ALREADY_LIVE" ||
      code === "TEXAS_ACCESS_AVAILABLE" ||
      code === "WAITLIST_NOT_REQUIRED"
    );
  }

  function redirectToTexasLaunchGate() {
    window.location.assign(buildLaunchGateUrl("waitlist_texas_available", "TX"));
  }

  async function runGeoCheck(payload, sourceLabel) {
    lastGeo = {
      lat: null,
      lng: null,
      accuracyMeters: null,
      zip: null,
      ...payload
    };

    if (launchMode === "WAITLIST_ONLY") {
      showWaitlist("We're in waitlist-only mode right now. Join the waitlist below.");
      return;
    }

    let response;
    try {
      response = await postJson(`${API_BASE_URL}/v1/launch/geo-check`, payload);
    } catch (error) {
      setMessage(stepMessage, "We could not check your location right now. You can join the waitlist instead.", true);
      return;
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }

    if (!response.ok || !data) {
      setMessage(stepMessage, "We could not check your location right now. You can join the waitlist instead.", true);
      return;
    }

    lastDecision = data;
    track("landing_geo_result", {
      mode: data.mode,
      reasonCodes: data.reasonCodes
    });

    if (data.allowed && data.mode === "IN_PILOT") {
      if (inviteRequired && !inviteValid) {
        setInviteVisible(true);
        setInviteMessage("Invite code required to continue.", true);
        return;
      }
      const gateParam = sourceLabel === "zip" ? "zip_in_pilot" : "in_pilot";
      window.location.assign(buildLaunchGateUrl(gateParam));
      return;
    }

    if (data.mode === "UNKNOWN" || data.recommendedNextStep === "REQUEST_GEO") {
      setMessage(stepMessage, "We need a more precise location. Enter your ZIP to continue.", true);
      return;
    }

    showWaitlist("Looks like we're not in your area yet. Join the waitlist below.");
  }

  async function validateInvite(token) {
    const trimmed = token.trim();
    if (!trimmed) {
      inviteValid = false;
      setInviteMessage("Enter an invite code to continue.", true);
      return;
    }
    if (launchMode === "WAITLIST_ONLY") {
      inviteValid = false;
      setInviteMessage("We're in waitlist-only mode right now.", true);
      return;
    }
    setInviteMessage("Validating invite...", false);
    let response;
    try {
      response = await postJson(`${API_BASE_URL}/v1/invites/validate`, { token: trimmed });
    } catch (error) {
      response = null;
    }

    if (!response || !response.ok) {
      inviteValid = false;
      setInviteMessage("We could not validate that invite right now.", true);
      return;
    }

    let data = null;
    try {
      data = await response.json();
    } catch (error) {
      data = null;
    }

    if (!data || !data.valid) {
      inviteValid = false;
      setInviteMessage("Invite code not recognized. Please double-check.", true);
      return;
    }

    inviteValid = true;
    inviteToken = trimmed;
    setInviteMessage("Invite verified. You can continue.", false);
    if (lastDecision && lastDecision.allowed && lastDecision.mode === "IN_PILOT") {
      const gateParam = typeof lastGeo.zip === "string" && /^[0-9]{5}$/.test(lastGeo.zip)
        ? "zip_in_pilot"
        : "in_pilot";
      window.location.assign(buildLaunchGateUrl(gateParam));
    }
  }

  ctaLinks.forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      track("landing_cta_click");
      openModal();
    });
  });

  modal.querySelectorAll("[data-gate-close]").forEach((element) => {
    element.addEventListener("click", () => {
      closeModal();
    });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal.classList.contains("is-open")) {
      closeModal();
    }
  });

  if (waitlistLink) {
    waitlistLink.setAttribute("href", WAITLIST_URL);
    waitlistLink.addEventListener("click", (event) => {
      event.preventDefault();
      showWaitlist();
    });
  }

  if (backButton) {
    backButton.addEventListener("click", () => {
      setStep("check");
      setMessage(stepMessage, "");
      setMessage(waitlistMessage, "");
    });
  }

  if (useLocationButton) {
    useLocationButton.addEventListener("click", () => {
      if (!navigator.geolocation) {
        setMessage(stepMessage, "Location is not available. Enter a ZIP code instead.", true);
        return;
      }

      setBusy(true);
      setMessage(stepMessage, "Checking your location...");

      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const coords = position.coords || {};
          const payload = {
            lat: typeof coords.latitude === "number" ? coords.latitude : null,
            lng: typeof coords.longitude === "number" ? coords.longitude : null,
            accuracyMeters: typeof coords.accuracy === "number" ? coords.accuracy : null
          };
          try {
            await runGeoCheck(payload, "gps");
          } finally {
            setBusy(false);
          }
        },
        () => {
          setBusy(false);
          setMessage(stepMessage, "No worries - enter your ZIP to check Texas availability.", true);
        },
        {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0
        }
      );
    });
  }

  if (zipSubmitButton && zipInput) {
    zipSubmitButton.addEventListener("click", async () => {
      const zip = zipInput.value.trim();
      if (!/^[0-9]{5}$/.test(zip)) {
        setMessage(stepMessage, "Enter a valid 5-digit ZIP code.", true);
        return;
      }
      setBusy(true);
      setMessage(stepMessage, "Checking your ZIP...");
      try {
        await runGeoCheck({ zip }, "zip");
      } finally {
        setBusy(false);
      }
    });
  }

  if (inviteSubmitButton && inviteInput) {
    inviteInput.addEventListener("input", () => {
      inviteToken = inviteInput.value;
      inviteValid = false;
      setInviteMessage("");
    });
    inviteSubmitButton.addEventListener("click", async () => {
      inviteToken = inviteInput.value;
      await validateInvite(inviteToken);
    });
  }

  if (waitlistForm) {
    waitlistForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = waitlistEmail && waitlistEmail.value.trim() ? waitlistEmail.value.trim() : null;
      const phone = waitlistPhone && waitlistPhone.value.trim() ? waitlistPhone.value.trim() : null;

      if (!email && !phone) {
        setMessage(waitlistMessage, "Add an email or phone number so we can notify you.", true);
        return;
      }

      setMessage(waitlistMessage, "Adding you to the waitlist...");

      const payload = {
        email,
        phone,
        lat: typeof lastGeo.lat === "number" ? lastGeo.lat : null,
        lng: typeof lastGeo.lng === "number" ? lastGeo.lng : null,
        accuracyMeters: typeof lastGeo.accuracyMeters === "number" ? lastGeo.accuracyMeters : null,
        zip: typeof lastGeo.zip === "string" ? lastGeo.zip : null,
        state: hasTexasAdmissionReason(lastDecision) ? "TX" : null,
        source: "landing"
      };

      let response;
      try {
        response = await postJson(`${API_BASE_URL}/v1/launch/waitlist`, payload);
      } catch (error) {
        response = null;
      }

      let data = null;
      if (response) {
        try {
          data = await response.json();
        } catch (error) {
          data = null;
        }
      }

      if (!response || !response.ok) {
        if (isTexasEligibleWaitlistResponse(data)) {
          redirectToTexasLaunchGate();
          return;
        }
        setMessage(waitlistMessage, "We could not join the waitlist right now. You can still join at the waitlist page.", true);
        return;
      }

      if (isTexasEligibleWaitlistResponse(data)) {
        redirectToTexasLaunchGate();
        return;
      }

      track("landing_waitlist_joined");
      setStep("success");
    });
  }
})();
