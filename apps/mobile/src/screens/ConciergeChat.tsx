import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ScrollView, Linking } from "react-native";
import { fetchPreviousByEmail, startIntake, replyIntake, completeIntake } from "../api/concierge";
import { getSuggestions, getOpeners, draftIntro } from "../api/matches";
import { startVerification, completeMock, getVerifyStatus } from "../api/verify";
import { analyzePhotoUrl } from "../api/photos";
import { confirmPlan, listPlans, cancelPlan, planIcsUrl, planGoogleUrl, planAppleUrl, setReminder, clearReminder, dismissReminder } from "../api/calendar";

type Msg = { role: "user" | "assistant"; text: string };
type Suggestion = { id:string; name:string; age:number; distance_km:number; score:number; brief:string };
type ThreadMsg = { from: "you" | "them"; text: string };
type PlanEvent = {
  id: string; withName: string; title: string;
  day: string | null; window: string | null; vibe: string | null; area: string | null;
  notes: string | null; status: "confirmed" | "canceled"; createdAt: string;
  reminder?: { minutesBefore: number; preset?: string | null; triggerAtUtc: string; dismissed?: boolean; createdAt: string } | null;
};

export default function ConciergeChat() {
  const [name, setName] = useState("Tina");
  const [email, setEmail] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<any | null>(null);

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [openers, setOpeners] = useState<Record<string,string[]>>({});
  const [introDrafts, setIntroDrafts] = useState<Record<string, any>>({});

  // Identity & Photo
  const [verifyToken, setVerifyToken] = useState<string | null>(null);
  const [verifyStatus, setVerifyStatus] = useState<{ verified_today: boolean; verified_at: string | null } | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [photoTags, setPhotoTags] = useState<any | null>(null);

  // Start Intro panel state (per suggestion)
  const [introOpen, setIntroOpen] = useState<Record<string, boolean>>({});
  const [introThreads, setIntroThreads] = useState<Record<string, ThreadMsg[]>>({});
  const [introComposer, setIntroComposer] = useState<Record<string, string>>({});

  // NEW: My Plans
  const [plans, setPlans] = useState<PlanEvent[]>([]);
  const [planNote, setPlanNote] = useState<Record<string,string>>({}); // note per suggestion

  const hasSavedNoSession = !!snapshot && !sessionId;

  function localTime(iso?: string | null) {
    if (!iso) return "�";
    try {
      const d = new Date(iso);
      const dd = d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
      const tt = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
      return `${dd} � ${tt}`;
    } catch {
      return iso || "�";
    }
  }

  // cross-platform copy helper
  async function copy(text: string) {
    try {
      if (typeof navigator !== "undefined" && (navigator as any).clipboard?.writeText) {
        await (navigator as any).clipboard.writeText(text);
        setMsgs(m => [...m, { role: "assistant", text: "Copied to clipboard." }]);
      } else {
        setMsgs(m => [...m, { role: "assistant", text: "Copy not available on this device." }]);
      }
    } catch {
      setMsgs(m => [...m, { role: "assistant", text: "Could not copy." }]);
    }
  }

  // concierge preload / chat
  const preload = async () => {
    const e = email.trim();
    if (!e) {
      setMsgs([{ role:"assistant", text:"Enter your email, then tap Check My Saved Profile." }]);
      return;
    }
    try {
      const j = await fetchPreviousByEmail(e);
      if (j.ok && j.snapshot) {
        setSnapshot(j.snapshot);
        setMsgs([{ role:"assistant", text:"Welcome back — your saved profile is loaded. Tap ‘See Matches’, or Update Profile to revise." }]);
      } else {
        setSnapshot(null);
        setMsgs([{ role:"assistant", text:"No saved profile found. Tap Begin to start." }]);
      }
      // always refresh plans after lookup
      await refreshPlans();
    } catch {
      setMsgs([{ role:"assistant", text:"Could not check saved profile." }]);
    }
  };

  const begin = async () => {
    if (busy) return;
    setBusy(true);
    setMsgs([]); setSuggestions([]); setOpeners({}); setIntroDrafts({});
    setIntroOpen({}); setIntroThreads({}); setIntroComposer({});
    try {
      const j = await startIntake(name, email.trim() || undefined);
      if (j.ok) {
        setSessionId(j.sessionId);
        if (j.savedSnapshot && !snapshot) setSnapshot(j.savedSnapshot);
        setMsgs([{ role:"assistant", text: j.reply || "Let’s refine your profile." }]);
      } else {
        setMsgs([{ role:"assistant", text:j.error || "Could not start intake." }]);
      }
    } finally { setBusy(false); }
  };

  const send = async () => {
    if (!sessionId || !input.trim() || busy) return;
    const userText = input.trim();
    setInput("");
    setMsgs(m => [...m, { role:"user", text:userText }]);
    setBusy(true);
    try {
      const j = await replyIntake(sessionId, userText);
      if (j.ok) setMsgs(m => [...m, { role:"assistant", text: j.reply }]);
      else setMsgs(m => [...m, { role:"assistant", text: j.error || "Hmm, try again." }]);
    } finally { setBusy(false); }
  };

  const finish = async () => {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      const j = await completeIntake(sessionId, email.trim() || undefined);
      if (j.ok) {
        setSnapshot(j.snapshot);
        setSessionId(null); // go back to fast-path panel
        setMsgs(m => [...m, { role:"assistant", text:"Profile saved. Tap ‘See Matches’ to view suggestions." }]);
      } else {
        setMsgs(m => [...m, { role:"assistant", text: j.error || "Could not build snapshot." }]);
      }
    } finally { setBusy(false); }
  };

  // matches
  const seeMatches = async () => {
    if (!snapshot || busy) return;
    setBusy(true);
    try {
      const j = await getSuggestions(snapshot, name);
      if (j.ok) setSuggestions(j.suggestions || []);
    } finally { setBusy(false); }
  };

  const fetchOpenersFor = async (s: Suggestion) => {
    const j = await getOpeners(name, s.name, s.brief);
    setOpeners(prev => ({ ...prev, [s.id]: j.openers || [] }));
  };

  const fetchIntroDraftFor = async (s: Suggestion) => {
    const j = await draftIntro(name, s.name, s.brief);
    if (j.ok) {
      setIntroDrafts(prev => ({ ...prev, [s.id]: j.draft }));
      return j.draft;
    }
    return null;
  };

  // intro thread
  const startIntro = async (s: Suggestion) => {
    let draft = introDrafts[s.id];
    if (!draft) draft = await fetchIntroDraftFor(s);
    const seed =
      draft?.opener ||
      (openers[s.id]?.[0] ?? `Hi ${s.name} — up for a quick coffee nearby?`);
    setIntroComposer(prev => ({ ...prev, [s.id]: seed }));
    setIntroOpen(prev => ({ ...prev, [s.id]: true }));
    setIntroThreads(prev => prev[s.id] ? prev : { ...prev, [s.id]: [] });
  };

  const sendIntro = async (s: Suggestion) => {
    const text = (introComposer[s.id] || "").trim();
    if (!text) return;
    setIntroThreads(prev => ({
      ...prev,
      [s.id]: [...(prev[s.id] || []), { from: "you", text }],
    }));
    setIntroComposer(prev => ({ ...prev, [s.id]: "" }));
    const plan = introDrafts[s.id]?.plan || {};
    const reply = `That works for me — ${plan.day ?? "this week"} ${plan.window ?? ""} is good. ${plan.vibe ? `A ${plan.vibe}` : "A coffee"} in ${plan.area ?? "a convenient spot"} sounds nice.`;
    setIntroThreads(prev => ({
      ...prev,
      [s.id]: [...(prev[s.id] || []), { from: "you", text }, { from: "them", text: reply }],
    }));
  };

  // calendar helpers
  const refreshPlans = async () => {
    const e = email.trim();
    if (!e) return;
    const j = await listPlans(e);
    if (j.ok) setPlans(j.events || []);
  };

  const confirmOnCalendar = async (s: Suggestion) => {
    const e = email.trim();
    if (!e) { setMsgs(m => [...m, { role:"assistant", text:"Add your email first." }]); return; }
    let draft = introDrafts[s.id];
    if (!draft) draft = await fetchIntroDraftFor(s);
    const plan = draft?.plan;
    if (!plan) { setMsgs(m => [...m, { role:"assistant", text:"No plan available yet — tap Draft Intro first." }]); return; }
    const note = (planNote[s.id] || "").trim() || undefined;
    const resp = await confirmPlan(e, s.name, plan, note);
    if (resp.ok) {
      setMsgs(m => [...m, { role:"assistant", text:`Added to plans: ${resp.event?.title || "Plan"}.` }]);
      await refreshPlans();
    } else {
      setMsgs(m => [...m, { role:"assistant", text: resp.error || "Could not confirm plan." }]);
    }
  };

  const cancelPlanById = async (id: string) => {
    const e = email.trim();
    if (!e || !id) return;
    const j = await cancelPlan(e, id);
    if (j.ok) {
      setPlans(p => p.map(ev => ev.id === id ? { ...ev, status: "canceled" } : ev));
      setMsgs(m => [...m, { role:"assistant", text:"Plan canceled." }]);
    }
  };

  const copyPlanSummary = async (ev: PlanEvent) => {
    const line = `${ev.title} — ${ev.day ?? ""} • ${ev.window ?? ""} • ${ev.vibe ?? ""} • ${ev.area ?? ""}`.trim();
    await copy(line);
  };

  // score bar
  const ScoreBar = ({ score }: { score: number }) => (
    <View style={{ height: 8, backgroundColor: "#e5e7eb", borderRadius: 999, marginTop: 4 }}>
      <View style={{
        height: 8,
        borderRadius: 999,
        width: `${Math.max(0, Math.min(100, score))}%`,
        backgroundColor: "#10b981"
      }} />
    </View>
  );

  const setRem = async (ev: PlanEvent, preset: "30m"|"1h"|"2h"|"1d") => {
    const e = email.trim();
    if (!e) return;
    const j = await setReminder(e, ev.id, preset);
    if (j.ok) setPlans(p => p.map(x => x.id === ev.id ? j.event : x));
  };

  const clearRem = async (ev: PlanEvent) => {
    const e = email.trim();
    if (!e) return;
    const j = await clearReminder(e, ev.id);
    if (j.ok) setPlans(p => p.map(x => x.id === ev.id ? j.event : x));
  };

  const dismissRem = async (ev: PlanEvent) => {
    const e = email.trim();
    if (!e) return;
    const j = await dismissReminder(e, ev.id);
    if (j.ok) setPlans(p => p.map(x => x.id === ev.id ? j.event : x));
  };

  return (
    <View style={{ flex:1, padding:16, gap:12 }}>
      {/* Email remember-me */}
      <View style={{ gap:8 }}>
        <Text style={{ fontSize:16, fontWeight:"600" }}>Your email (to remember you)</Text>
        <TextInput
          placeholder="you@example.com" value={email} onChangeText={setEmail}
          autoCapitalize="none" keyboardType="email-address"
          style={{ borderWidth:1, borderColor:"#ccc", borderRadius:8, padding:10 }}
        />
        <TouchableOpacity onPress={preload} style={{ backgroundColor:"#64748b", padding:12, borderRadius:8 }}>
          <Text style={{ color:"white", fontWeight:"600", textAlign:"center" }}>Check My Saved Profile</Text>
        </TouchableOpacity>
      </View>

      {/* Identity & Photo */}
      <View style={{ gap: 8, paddingTop: 6 }}>
        <Text style={{ fontSize: 16, fontWeight: "700" }}>Identity & Photo</Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <TouchableOpacity
            onPress={async () => {
              const e = email.trim();
              if (!e) { setMsgs(m => [...m, { role:"assistant", text:"Add your email first." }]); return; }
              const j = await startVerification(e);
              if (j.ok && j.mode === "mock") {
                setVerifyToken(j.token);
                setMsgs(m => [...m, { role:"assistant", text:"Mock verification started — tap ‘Complete Mock Now’ when ready." }]);
              } else if (j.ok && j.mode === "stripe") {
                setMsgs(m => [...m, { role:"assistant", text:"Stripe verification started — complete in hosted flow, then tap Refresh Status." }]);
              } else {
                setMsgs(m => [...m, { role:"assistant", text: j.error || "Could not start verification." }]);
              }
            }}
            style={{ backgroundColor: "#1e90ff", padding: 10, borderRadius: 8 }}
          >
            <Text style={{ color: "white", fontWeight: "600" }}>Start Verification</Text>
          </TouchableOpacity>

          {verifyToken && (
            <TouchableOpacity
              onPress={async () => {
                const j = await completeMock(verifyToken);
                if (j.ok) {
                  setMsgs(m => [...m, { role:"assistant", text:"Verification complete (mock). Tap Refresh Status." }]);
                  setVerifyToken(null);
                } else {
                  setMsgs(m => [...m, { role:"assistant", text:"Mock complete failed." }]);
                }
              }}
              style={{ backgroundColor: "#10b981", padding: 10, borderRadius: 8 }}
            >
              <Text style={{ color: "white", fontWeight: "600" }}>Complete Mock Now</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            onPress={async () => {
              const e = email.trim();
              if (!e) { setMsgs(m => [...m, { role:"assistant", text:"Add your email first." }]); return; }
              const j = await getVerifyStatus(e);
              if (j.ok) {
                setVerifyStatus({ verified_today: !!j.verified_today, verified_at: j.verified_at || null });
                if (j.verified_today) setMsgs(m => [...m, { role:"assistant", text:"Verified Today ✓" }]);
                else setMsgs(m => [...m, { role:"assistant", text:"Not verified today." }]);
              }
            }}
            style={{ backgroundColor: "#334155", padding: 10, borderRadius: 8 }}
          >
            <Text style={{ color: "white", fontWeight: "600" }}>Refresh Status</Text>
          </TouchableOpacity>
        </View>

        {verifyStatus?.verified_today && (
          <View style={{ marginTop: 6, padding: 8, backgroundColor: "#ecfdf5", borderRadius: 8 }}>
            <Text>Verified Today ✓ {verifyStatus.verified_at ? `• ${verifyStatus.verified_at}` : ""}</Text>
          </View>
        )}

        <View style={{ gap: 8, marginTop: 8 }}>
          <TextInput
            placeholder="Paste a public photo URL (web-accessible)"
            value={photoUrl}
            onChangeText={setPhotoUrl}
            autoCapitalize="none"
            style={{ borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10 }}
          />
          <TouchableOpacity
            onPress={async () => {
              if (!photoUrl.trim()) { setMsgs(m => [...m, { role:"assistant", text:"Add a photo URL first." }]); return; }
              const j = await analyzePhotoUrl(photoUrl.trim(), email.trim() || undefined);
              if (j.ok) {
                setPhotoTags(j.tags);
                setMsgs(m => [...m, { role:"assistant", text:"Photo analyzed." }]);
              } else {
                setMsgs(m => [...m, { role:"assistant", text: j.error || "Analyze failed." }]);
              }
            }}
            style={{ backgroundColor: "#1e90ff", padding: 10, borderRadius: 8 }}
          >
            <Text style={{ color: "white", fontWeight: "600" }}>Analyze Photo URL</Text>
          </TouchableOpacity>

          {photoTags && (
            <View style={{ gap: 6, paddingTop: 4 }}>
              <Text style={{ fontWeight: "700" }}>Tags</Text>
              <Text>Hair: {photoTags.hair_color ?? "—"} • {photoTags.hair_length ?? "—"}</Text>
              <Text>Glasses: {photoTags.glasses ?? "—"} • Beard: {photoTags.beard ?? "—"} • Smile: {photoTags.smile ?? "—"}</Text>
              {Array.isArray(photoTags.dominant_colors) && photoTags.dominant_colors.length > 0 && (
                <View style={{ flexDirection: "row", gap: 6, marginTop: 4 }}>
                  {photoTags.dominant_colors.slice(0,5).map((hex: string, i: number) => (
                    <View key={i} style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: "#e5e7eb", backgroundColor: hex }} />
                  ))}
                </View>
              )}
            </View>
          )}
        </View>
      </View>

      {/* My Plans */}
      <View style={{ gap:8, marginTop: 4 }}>
        <View style={{ flexDirection:"row", justifyContent:"space-between", alignItems:"center" }}>
          <Text style={{ fontSize:16, fontWeight:"700" }}>My Plans</Text>
          <TouchableOpacity onPress={refreshPlans} style={{ backgroundColor:"#e5e7eb", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}>
            <Text>Refresh</Text>
          </TouchableOpacity>
        </View>
        {plans.length === 0 ? (
          <Text style={{ color:"#64748b" }}>No confirmed plans yet.</Text>
        ) : (
          <View style={{ gap:8 }}>
            {plans.map(ev => (
              <View key={ev.id} style={{ borderWidth:1, borderColor:"#eee", borderRadius:10, padding:10, backgroundColor:"#fafafa" }}>
                <Text style={{ fontWeight:"700" }}>{ev.title}</Text>
                <Text style={{ marginTop:4 }}>{ev.day ?? "—"} • {ev.window ?? "—"}</Text>
                <Text style={{ marginTop:2 }}>{ev.vibe ?? "—"} • {ev.area ?? "—"}</Text>
                <Text style={{ marginTop:2, color: ev.status === "confirmed" ? "#065f46" : "#991b1b" }}>
                  Status: {ev.status}
                </Text>
                <View style={{ marginTop:8, gap:6 }}>
                  <Text style={{ fontWeight:"600" }}>Reminder</Text>
                  <View style={{ flexDirection:"row", gap:8, flexWrap:"wrap" }}>
                    <TouchableOpacity onPress={() => clearRem(ev)} style={{ backgroundColor:"#e5e7eb", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}>
                      <Text>None</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setRem(ev, "30m")} style={{ backgroundColor:"#f3f4f6", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}>
                      <Text>30m</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setRem(ev, "1h")} style={{ backgroundColor:"#f3f4f6", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}>
                      <Text>1h</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setRem(ev, "2h")} style={{ backgroundColor:"#f3f4f6", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}>
                      <Text>2h</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setRem(ev, "1d")} style={{ backgroundColor:"#f3f4f6", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}>
                      <Text>1d</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={{ flexDirection:"row", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                    <Text style={{ color:"#334155" }}>
                      Next: {ev.reminder?.triggerAtUtc ? localTime(ev.reminder.triggerAtUtc) : "�"}
                      {ev.reminder?.dismissed ? " � dismissed" : ""}
                    </Text>
                    {ev.reminder && !ev.reminder.dismissed && (
                      <TouchableOpacity onPress={() => dismissRem(ev)} style={{ backgroundColor:"#fde68a", paddingVertical:4, paddingHorizontal:8, borderRadius:6 }}>
                        <Text>Mark Done</Text>
                      </TouchableOpacity>
                    )}
                    {ev.reminder && (
                      <TouchableOpacity onPress={() => clearRem(ev)} style={{ backgroundColor:"#fee2e2", paddingVertical:4, paddingHorizontal:8, borderRadius:6 }}>
                        <Text>Cancel Reminder</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                <View style={{ flexDirection:"row", gap:8, marginTop:10, flexWrap:"wrap" }}>
                  <TouchableOpacity onPress={() => copyPlanSummary(ev)} style={{ backgroundColor:"#334155", padding:8, borderRadius:8 }}>
                    <Text style={{ color:"white", fontWeight:"600" }}>Copy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      const url = planGoogleUrl(ev);
                      Linking.openURL(url);
                    }}
                    style={{ backgroundColor:"#22c55e", padding:8, borderRadius:8 }}
                  >
                    <Text style={{ color:"white", fontWeight:"600" }}>Add to Google</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      const url = planAppleUrl(email.trim(), ev.id);
                      Linking.openURL(url);
                    }}
                    style={{ backgroundColor:"#111827", padding:8, borderRadius:8 }}
                  >
                    <Text style={{ color:"white", fontWeight:"600" }}>Add to Apple</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      const url = planIcsUrl(email.trim(), ev.id);
                      Linking.openURL(url);
                    }}
                    style={{ backgroundColor:"#0ea5e9", padding:8, borderRadius:8 }}
                  >
                    <Text style={{ color:"white", fontWeight:"600" }}>Download .ics</Text>
                  </TouchableOpacity>
                  {ev.status === "confirmed" && (
                    <TouchableOpacity onPress={() => cancelPlanById(ev.id)} style={{ backgroundColor:"#991b1b", padding:8, borderRadius:8 }}>
                      <Text style={{ color:"white", fontWeight:"600" }}>Cancel</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </View>

      {/* Fast-path Resume panel */}
      {!!snapshot && !sessionId && (
        <View style={{ gap:8, padding:12, borderWidth:1, borderColor:"#e5e7eb", borderRadius:10, backgroundColor:"#fafafa" }}>
          <Text style={{ fontWeight:"700" }}>Welcome back — your saved profile is ready.</Text>
          <View style={{ flexDirection:"row", gap:8 }}>
            <TouchableOpacity onPress={seeMatches} style={{ backgroundColor:"#334155", padding:12, borderRadius:10 }}>
              <Text style={{ color:"white", fontWeight:"600" }}>See Matches</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={begin} style={{ backgroundColor:"#1e90ff", padding:12, borderRadius:10 }}>
              <Text style={{ color:"white", fontWeight:"600" }}>Update Profile</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Begin block (when no session & no snapshot) */}
      {!sessionId && !snapshot && (
        <View style={{ gap:8 }}>
          <Text style={{ fontSize:18, fontWeight:"bold" }}>Concierge Intake</Text>
          <TextInput
            placeholder="Your name" value={name} onChangeText={setName}
            style={{ borderWidth:1, borderColor:"#ccc", borderRadius:8, padding:10 }}
          />
          <TouchableOpacity onPress={begin} style={{ backgroundColor:"#1e90ff", padding:14, borderRadius:10 }}>
            <Text style={{ color:"white", textAlign:"center", fontWeight:"600" }}>{busy ? "Starting..." : "Begin"}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Chat area (active session) */}
      {!!sessionId && (
        <>
          <FlatList
            style={{ flex:1, maxHeight:280 }}
            data={msgs}
            keyExtractor={(_, i) => String(i)}
            renderItem={({ item }) => (
              <View style={{
                alignSelf: item.role === "user" ? "flex-end" : "flex-start",
                backgroundColor: item.role === "user" ? "#e6f0ff" : "#f2f2f2",
                padding:10, borderRadius:10, marginVertical:4, maxWidth:"90%"
              }}>
                <Text>{item.text}</Text>
              </View>
            )}
          />
          {busy && (
            <View style={{ alignSelf:"flex-start", backgroundColor:"#f2f2f2", padding:8, borderRadius:8, marginTop:4 }}>
              <Text>…thinking</Text>
            </View>
          )}
          <View style={{ flexDirection:"row", gap:8 }}>
            <TextInput
              placeholder="Type your reply…" value={input} onChangeText={setInput} onSubmitEditing={send}
              style={{ flex:1, borderWidth:1, borderColor:"#ccc", borderRadius:8, padding:10 }} editable={!busy}
            />
            <TouchableOpacity onPress={send} disabled={busy} style={{ backgroundColor:"#1e90ff", padding:12, borderRadius:10 }}>
              <Text style={{ color:"white", fontWeight:"600" }}>Send</Text>
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection:"row", gap:8, marginTop:8 }}>
            <TouchableOpacity onPress={finish} disabled={busy || !sessionId} style={{ backgroundColor:"#10b981", padding:12, borderRadius:10 }}>
              <Text style={{ color:"white", fontWeight:"600" }}>Finish & Save Profile</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={seeMatches} disabled={busy || !snapshot} style={{ backgroundColor:"#334155", padding:12, borderRadius:10 }}>
              <Text style={{ color:"white", fontWeight:"600" }}>See Matches</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Suggestions + actions */}
      {suggestions.length > 0 && (
        <ScrollView contentContainerStyle={{ gap:12, marginTop:12 }}>
          <Text style={{ fontSize:18, fontWeight:"700" }}>Suggestions</Text>
          {suggestions.map(s => (
            <View key={s.id} style={{ borderWidth:1, borderColor:"#eee", borderRadius:10, padding:12 }}>
              <Text style={{ fontWeight:"700" }}>{s.name} • {s.age} • {s.distance_km} km away</Text>
              <Text style={{ marginTop:6 }}>Score: {s.score}/100</Text>
              <ScoreBar score={s.score} />
              <Text style={{ marginTop:6 }}>{s.brief}</Text>

              {/* Optional note for the plan */}
              <TextInput
                placeholder="Optional note for this plan…"
                value={planNote[s.id] ?? ""}
                onChangeText={(t) => setPlanNote(prev => ({ ...prev, [s.id]: t }))}
                style={{ marginTop:8, borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:8 }}
              />

              <View style={{ flexDirection:"row", gap:8, marginTop:10, flexWrap:"wrap" }}>
                <TouchableOpacity onPress={() => fetchOpenersFor(s)} style={{ backgroundColor:"#1e90ff", padding:10, borderRadius:8 }}>
                  <Text style={{ color:"white", fontWeight:"600" }}>Get 3 Openers</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={async () => { await fetchIntroDraftFor(s); }} style={{ backgroundColor:"#10b981", padding:10, borderRadius:8 }}>
                  <Text style={{ color:"white", fontWeight:"600" }}>Draft Intro</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => startIntro(s)} style={{ backgroundColor:"#7c3aed", padding:10, borderRadius:8 }}>
                  <Text style={{ color:"white", fontWeight:"600" }}>Start Intro</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => confirmOnCalendar(s)} style={{ backgroundColor:"#0ea5e9", padding:10, borderRadius:8 }}>
                  <Text style={{ color:"white", fontWeight:"600" }}>Confirm on Calendar</Text>
                </TouchableOpacity>
              </View>

              {/* Openers */}
              {openers[s.id]?.length ? (
                <View style={{ marginTop:8, gap:6 }}>
                  {openers[s.id].map((o, i) => (
                    <View key={i} style={{ backgroundColor:"#f7f7f7", padding:8, borderRadius:8, flexDirection:"row", justifyContent:"space-between", alignItems:"center" }}>
                      <Text style={{ flex:1, paddingRight:8 }}>{o}</Text>
                      <TouchableOpacity onPress={() => copy(o)} style={{ backgroundColor:"#334155", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}>
                        <Text style={{ color:"white", fontWeight:"600" }}>Copy</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              ) : null}

              {/* Intro Draft */}
              {introDrafts[s.id] ? (
                <View style={{ marginTop:8, backgroundColor:"#f0fdf4", padding:10, borderRadius:8, gap:6 }}>
                  <Text style={{ fontWeight:"700" }}>Intro Draft</Text>
                  <Text>Opener: {introDrafts[s.id].opener}</Text>
                  <Text>Plan: {introDrafts[s.id].plan?.day} • {introDrafts[s.id].plan?.window} • {introDrafts[s.id].plan?.vibe} • {introDrafts[s.id].plan?.area}</Text>
                  <TouchableOpacity
                    onPress={async () => {
                      const d = introDrafts[s.id];
                      const line = `${d?.opener ?? ""} — ${d?.plan?.day ?? ""} • ${d?.plan?.window ?? ""} • ${d?.plan?.vibe ?? ""} • ${d?.plan?.area ?? ""}`.trim();
                      await copy(line);
                    }}
                    style={{ backgroundColor:"#065f46", padding:10, borderRadius:8 }}
                  >
                    <Text style={{ color:"white", fontWeight:"600" }}>Copy Full Intro</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* Start Intro panel */}
              {introOpen[s.id] && (
                <View style={{ marginTop:8, borderWidth:1, borderColor:"#e5e7eb", borderRadius:10, padding:10, backgroundColor:"#fafafa", gap:8 }}>
                  <Text style={{ fontWeight:"700" }}>Intro Thread</Text>
                  {(introThreads[s.id] || []).map((m, idx) => (
                    <View key={idx} style={{
                      alignSelf: m.from === "you" ? "flex-end" : "flex-start",
                      backgroundColor: m.from === "you" ? "#e6f0ff" : "#f2f2f2",
                      padding:8, borderRadius:8, marginVertical:2, maxWidth:"90%"
                    }}>
                      <Text>{m.text}</Text>
                    </View>
                  ))}
                  <View style={{ flexDirection:"row", gap:8 }}>
                    <TextInput
                      placeholder="Type your intro…"
                      value={introComposer[s.id] ?? ""}
                      onChangeText={t => setIntroComposer(prev => ({ ...prev, [s.id]: t }))}
                      style={{ flex:1, borderWidth:1, borderColor:"#ccc", borderRadius:8, padding:10 }}
                    />
                    <TouchableOpacity onPress={() => sendIntro(s)} style={{ backgroundColor:"#1e90ff", padding:10, borderRadius:8 }}>
                      <Text style={{ color:"white", fontWeight:"600" }}>Send</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={{ flexDirection:"row", gap:8, flexWrap:"wrap" }}>
                    <TouchableOpacity onPress={() => copy(introComposer[s.id] ?? "")} style={{ backgroundColor:"#334155", padding:10, borderRadius:8 }}>
                      <Text style={{ color:"white", fontWeight:"600" }}>Copy Opener</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => {
                      const d = introDrafts[s.id];
                      const line = `${d?.opener ?? ""} — ${d?.plan?.day ?? ""} • ${d?.plan?.window ?? ""} • ${d?.plan?.vibe ?? ""} • ${d?.plan?.area ?? ""}`.trim();
                      copy(line);
                    }} style={{ backgroundColor:"#065f46", padding:10, borderRadius:8 }}>
                      <Text style={{ color:"white", fontWeight:"600" }}>Copy Full Intro</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => {
                      const t = introThreads[s.id] || [];
                      const joined = t.map(m => (m.from === "you" ? "You: " : "Them: ") + m.text).join("\n");
                      copy(joined);
                    }} style={{ backgroundColor:"#0f172a", padding:10, borderRadius:8 }}>
                      <Text style={{ color:"white", fontWeight:"600" }}>Copy Thread</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setIntroOpen(prev => ({ ...prev, [s.id]: false }))} style={{ backgroundColor:"#9ca3af", padding:10, borderRadius:8 }}>
                      <Text style={{ color:"white", fontWeight:"600" }}>Close</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

