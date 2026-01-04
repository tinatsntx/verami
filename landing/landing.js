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

  let lastGeo = {
    lat: null,
    lng: null,
    accuracyMeters: null,
    zip: null
  };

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

  function openModal() {
    lastGeo = {
      lat: null,
      lng: null,
      accuracyMeters: null,
      zip: null
    };
    setStep("check");
    setMessage(stepMessage, "");
    setMessage(waitlistMessage, "");
    modal.classList.add("is-open");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");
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

  async function runGeoCheck(payload, sourceLabel) {
    lastGeo = {
      lat: null,
      lng: null,
      accuracyMeters: null,
      zip: null,
      ...payload
    };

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

    track("landing_geo_result", {
      mode: data.mode,
      reasonCodes: data.reasonCodes
    });

    if (data.allowed && data.mode === "IN_PILOT") {
      const gateParam = sourceLabel === "zip" ? "zip_in_pilot" : "in_pilot";
      window.location.assign(`${INTAKE_APP_URL}/launch-gate?src=landing&gate=${gateParam}`);
      return;
    }

    showWaitlist("Looks like we're not in your area yet. Join the waitlist below.");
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
          setMessage(stepMessage, "No worries - enter your ZIP to check pilot availability.", true);
        },
        {
          enableHighAccuracy: false,
          timeout: 6000,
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
        zip: typeof lastGeo.zip === "string" ? lastGeo.zip : null,
        source: "landing"
      };

      let response;
      try {
        response = await postJson(`${API_BASE_URL}/v1/launch/waitlist`, payload);
      } catch (error) {
        response = null;
      }

      if (!response || !response.ok) {
        setMessage(waitlistMessage, "We could not join the waitlist right now. You can still join at the waitlist page.", true);
        return;
      }

      track("landing_waitlist_joined");
      setStep("success");
    });
  }
})();
