import React from "react";

type Answers = {
  height_ft?: string;
  height_in?: string;
  height_cm?: string;
  body_profile?: "lean" | "average" | "curvy" | "plus" | "athletic" | "";
  ethnicity?: string[];
  religion_importance?: "low" | "medium" | "high" | "";
  politics?: "left" | "center" | "right" | "";
  drinking_freq?: "never" | "rarely" | "socially" | "often" | "";
  cannabis_freq?: "never" | "rarely" | "socially" | "often" | "";
  kids_plan?: "want_soon" | "open" | "unsure" | "dont_want" | "have_and_done" | "";
  education_level?: "highschool" | "bachelor" | "master" | "doctorate" | "other" | "";
  income_bracket?: "under_50k" | "50_100k" | "100_200k" | "200k_plus" | "prefer_not" | "";
  orientation?: "straight" | "gay" | "lesbian" | "bisexual" | "pansexual" | "asexual" | "queer" | "other" | "";
};

const ETH_OPTIONS = [
  "African",
  "African American",
  "Arab",
  "East Asian",
  "South Asian",
  "Southeast Asian",
  "Hispanic/Latine",
  "Middle Eastern",
  "Native/Indigenous",
  "Pacific Islander",
  "White",
  "Mixed",
  "Other"
];

function readSessionStorage(key: string) {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(key);
}

export function SensitivePrefsCard() {
  const [open, setOpen] = React.useState(false);
  const [consent, setConsent] = React.useState(() => readSessionStorage("sensitiveConsent") === "true");
  const [answers, setAnswers] = React.useState<Answers>(() => {
    try {
      const raw = readSessionStorage("sensitiveAnswers");
      return raw ? (JSON.parse(raw) as Answers) : {};
    } catch {
      return {};
    }
  });

  function persist(nextAnswers: Answers, consentValue: boolean) {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem("sensitiveConsent", consentValue ? "true" : "false");
    window.sessionStorage.setItem("sensitiveAnswers", JSON.stringify(nextAnswers));
  }

  function normalize(input: Answers) {
    const out: Record<string, unknown> = { ...input };
    const ft = Number(input.height_ft);
    const inches = Number(input.height_in);
    if (!Number.isNaN(ft) && !Number.isNaN(inches)) {
      const totalIn = ft * 12 + inches;
      out.height_cm = Math.round(totalIn * 2.54).toString();
    } else if (input.height_cm) {
      out.height_cm = input.height_cm;
    }
    delete out.height_ft;
    delete out.height_in;
    Object.keys(out).forEach((key) => {
      const value = out[key];
      if (value === "" || (Array.isArray(value) && value.length === 0)) {
        delete out[key];
      }
    });
    return out;
  }

  function onAns<K extends keyof Answers>(key: K, value: Answers[K]) {
    setAnswers((prev) => ({ ...prev, [key]: value }));
  }

  function toggleEthnicity(value: string) {
    setAnswers((prev) => {
      const current = new Set(prev.ethnicity || []);
      if (current.has(value)) current.delete(value);
      else current.add(value);
      return { ...prev, ethnicity: Array.from(current) };
    });
  }

  function saveConsentAndAnswers() {
    const normalized = normalize(answers);
    setAnswers(normalized);
    setConsent(true);
    persist(normalized as Answers, true);
    if (typeof window !== "undefined") {
      window.alert("Saved — we’ll use these only to improve matches, never to reduce your visibility.");
    }
  }

  function clearAnswers() {
    setAnswers({});
    persist({}, consent);
  }

  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white/70 p-4 shadow-sm"
      aria-live="polite"
      style={{ marginBottom: 16 }}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Optional personal questions</p>
          <h3 className="text-base font-semibold text-slate-900">
            Add context the concierge uses to personalize matches
          </h3>
          <p className="text-sm text-slate-600">
            These answers never hide your profile. They unlock nuanced filters (heritage, lifestyle, future plans) so
            we can surface more aligned intros. Confidence stays the same; responses simply give the concierge richer
            context.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm hover:border-slate-400"
          aria-expanded={open}
        >
          {open ? "Hide questions" : "Answer now (optional)"}
        </button>
      </div>

      {open && (
        <div className="mt-4 grid gap-4">
          <div>
            <label>Height</label>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                placeholder="ft"
                value={answers.height_ft || ""}
                onChange={(event) => onAns("height_ft", event.target.value as Answers["height_ft"])}
                style={{ width: 60 }}
              />
              <input
                placeholder="in"
                value={answers.height_in || ""}
                onChange={(event) => onAns("height_in", event.target.value as Answers["height_in"])}
                style={{ width: 60 }}
              />
              <span style={{ alignSelf: "center" }}>or</span>
              <input
                placeholder="cm"
                value={answers.height_cm || ""}
                onChange={(event) => onAns("height_cm", event.target.value as Answers["height_cm"])}
                style={{ width: 80 }}
              />
            </div>
          </div>

          <div>
            <label>Body profile</label>
            <br />
            <select value={answers.body_profile || ""} onChange={(event) => onAns("body_profile", event.target.value as Answers["body_profile"])}>
              <option value="">(skip)</option>
              <option value="lean">Lean</option>
              <option value="average">Average</option>
              <option value="athletic">Athletic</option>
              <option value="curvy">Curvy</option>
              <option value="plus">Plus</option>
            </select>
          </div>

          <div>
            <label>Heritage / ethnicity (multi)</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {ETH_OPTIONS.map((option) => (
                <label
                  key={option}
                  style={{
                    display: "inline-flex",
                    gap: 6,
                    alignItems: "center",
                    border: "1px solid #ddd",
                    borderRadius: 8,
                    padding: "4px 8px"
                  }}
                >
                  <input
                    type="checkbox"
                    checked={(answers.ethnicity || []).includes(option)}
                    onChange={() => toggleEthnicity(option)}
                  />
                  {option}
                </label>
              ))}
            </div>
          </div>

          <div>
            <label>Religion / spirituality importance</label>
            <br />
            <select value={answers.religion_importance || ""} onChange={(event) => onAns("religion_importance", event.target.value as Answers["religion_importance"])}>
              <option value="">(skip)</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </div>

          <div>
            <label>Political lean (coarse)</label>
            <br />
            <select value={answers.politics || ""} onChange={(event) => onAns("politics", event.target.value as Answers["politics"])}>
              <option value="">(skip)</option>
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select>
          </div>

          <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <div>
              <label>Drinking</label>
              <br />
              <select value={answers.drinking_freq || ""} onChange={(event) => onAns("drinking_freq", event.target.value as Answers["drinking_freq"])}>
                <option value="">(skip)</option>
                <option value="never">Never</option>
                <option value="rarely">Rarely</option>
                <option value="socially">Socially</option>
                <option value="often">Often</option>
              </select>
            </div>
            <div>
              <label>Cannabis</label>
              <br />
              <select value={answers.cannabis_freq || ""} onChange={(event) => onAns("cannabis_freq", event.target.value as Answers["cannabis_freq"])}>
                <option value="">(skip)</option>
                <option value="never">Never</option>
                <option value="rarely">Rarely</option>
                <option value="socially">Socially</option>
                <option value="often">Often</option>
              </select>
            </div>
          </div>

          <div>
            <label>Kids / family plan</label>
            <br />
            <select value={answers.kids_plan || ""} onChange={(event) => onAns("kids_plan", event.target.value as Answers["kids_plan"])}>
              <option value="">(skip)</option>
              <option value="want_soon">Want soon</option>
              <option value="open">Open to kids</option>
              <option value="unsure">Unsure / later</option>
              <option value="dont_want">Don’t want</option>
              <option value="have_and_done">Have & done</option>
            </select>
          </div>

          <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
            <div>
              <label>Education</label>
              <br />
              <select value={answers.education_level || ""} onChange={(event) => onAns("education_level", event.target.value as Answers["education_level"])}>
                <option value="">(skip)</option>
                <option value="highschool">High school</option>
                <option value="bachelor">Bachelor</option>
                <option value="master">Master</option>
                <option value="doctorate">Doctorate</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label>Income (approx)</label>
              <br />
              <select value={answers.income_bracket || ""} onChange={(event) => onAns("income_bracket", event.target.value as Answers["income_bracket"])}>
                <option value="">(skip)</option>
                <option value="under_50k">Under $50k</option>
                <option value="50_100k">$50–100k</option>
                <option value="100_200k">$100–200k</option>
                <option value="200k_plus">$200k+</option>
                <option value="prefer_not">Prefer not to say</option>
              </select>
            </div>
          </div>

          <div>
            <label>Orientation</label>
            <br />
            <select value={answers.orientation || ""} onChange={(event) => onAns("orientation", event.target.value as Answers["orientation"])}>
              <option value="">(skip)</option>
              <option value="straight">Straight</option>
              <option value="gay">Gay</option>
              <option value="lesbian">Lesbian</option>
              <option value="bisexual">Bisexual</option>
              <option value="pansexual">Pansexual</option>
              <option value="asexual">Asexual</option>
              <option value="queer">Queer</option>
              <option value="other">Other</option>
            </select>
          </div>

          <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
            <button type="button" onClick={saveConsentAndAnswers} style={{ padding: "8px 12px" }}>
              Save (optional)
            </button>
            <button type="button" onClick={clearAnswers} style={{ padding: "8px 12px" }}>
              Clear
            </button>
          </div>

          {consent && (
            <div style={{ fontSize: 12, color: "#2e7d32" }}>
              Saved. We’ll only use these to improve your matches—never to reduce visibility.
            </div>
          )}
        </div>
      )}
    </section>
  );
}
