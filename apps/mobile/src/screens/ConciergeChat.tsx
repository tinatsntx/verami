import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ScrollView, Linking } from "react-native";
import { fetchPreviousByEmail, startIntake, replyIntake, completeIntake } from "../api/concierge";
import { getSuggestions, getOpeners, draftIntro } from "../api/matches";
import { startVerification, completeMock, getVerifyStatus } from "../api/verify";
import { analyzePhotoUrl } from "../api/photos";
import {
  confirmPlan, listPlans, cancelPlan, planIcsUrl, planGoogleUrl, planAppleUrl,
  setReminder, clearReminder, dismissReminder, reschedulePlan, suggestTimes
} from "../api/calendar";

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

  // Intro thread
  const [introOpen, setIntroOpen] = useState<Record<string, boolean>>({});
  const [introThreads, setIntroThreads] = useState<Record<string, ThreadMsg[]>>({});
  const [introComposer, setIntroComposer] = useState<Record<string, string>>({});

  // Plans
  const [plans, setPlans] = useState<PlanEvent[]>([]);
  const [planNote, setPlanNote] = useState<Record<string,string>>({});

  // Reschedule inline
  const [resOpen, setResOpen] = useState<Record<string, boolean>>({});
  const [resVals, setResVals] = useState<Record<string, { day: string; window: string; vibe: string; area: string; notes: string }>>({});

  // NEW: Suggest-times state (per plan)
  const [yourWins, setYourWins] = useState<Record<string,string>>({});
  const [theirWins, setTheirWins] = useState<Record<string,string>>({});
  const [timeSuggests, setTimeSuggests] = useState<Record<string, { day:string; window:string; vibe:string|null; area:string|null; why:string }[]>>({});

  const hasSavedNoSession = !!snapshot && !sessionId;

  function localTime(iso?: string | null) {
    if (!iso) return "—";
    try {
      const d = new Date(iso);
      const dd = d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
      const tt = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
      return `${dd} • ${tt}`;
    } catch { return iso || "—"; }
  }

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

  // Concierge preload / chat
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
        setSessionId(null);
        setMsgs(m => [...m, { role:"assistant", text:"Profile saved. Tap ‘See Matches’ to view suggestions." }]);
      } else {
        setMsgs(m => [...m, { role:"assistant", text: j.error || "Could not build snapshot." }]);
      }
    } finally { setBusy(false); }
  };

  // Matches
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
    if (j.ok) { setIntroDrafts(prev => ({ ...prev, [s.id]: j.draft })); return j.draft; }
    return null;
  };

  // Plans
  const refreshPlans = async () => {
    const e = email.trim(); if (!e) return;
    const j = await listPlans(e);
    if (j.ok) setPlans(j.events || []);
  };
  const confirmOnCalendar = async (s: Suggestion) => {
    const e = email.trim();
    if (!e) { setMsgs(m => [...m, { role:"assistant", text:"Add your email first." }]); return; }
    let draft = introDrafts[s.id]; if (!draft) draft = await fetchIntroDraftFor(s);
    const plan = draft?.plan;
    if (!plan) { setMsgs(m => [...m, { role:"assistant", text:"No plan available yet — tap Draft Intro first." }]); return; }
    const note = (planNote[s.id] || "").trim() || undefined;
    const resp = await confirmPlan(e, s.name, plan, note);
    if (resp.ok) { setMsgs(m => [...m, { role:"assistant", text:`Added to plans: ${resp.event?.title || "Plan"}.` }]); await refreshPlans(); }
    else setMsgs(m => [...m, { role:"assistant", text: resp.error || "Could not confirm plan." }]);
  };
  const cancelPlanById = async (id: string) => {
    const e = email.trim(); if (!e || !id) return;
    const j = await cancelPlan(e, id);
    if (j.ok) { setPlans(p => p.map(ev => ev.id === id ? { ...ev, status: "canceled" } : ev)); setMsgs(m => [...m, { role:"assistant", text:"Plan canceled." }]); }
  };
  const copyPlanSummary = async (ev: PlanEvent) => {
    const line = `${ev.title} — ${ev.day ?? ""} • ${ev.window ?? ""} • ${ev.vibe ?? ""} • ${ev.area ?? ""}`.trim();
    await copy(line);
  };

  // Reminders
  const setRem = async (ev: PlanEvent, preset: "30m"|"1h"|"2h"|"1d") => {
    const e = email.trim(); if (!e) return;
    const j = await setReminder(e, ev.id, preset);
    if (j.ok) setPlans(p => p.map(x => x.id === ev.id ? j.event : x));
  };
  const clearRem = async (ev: PlanEvent) => {
    const e = email.trim(); if (!e) return;
    const j = await clearReminder(e, ev.id);
    if (j.ok) setPlans(p => p.map(x => x.id === ev.id ? j.event : x));
  };
  const dismissRem = async (ev: PlanEvent) => {
    const e = email.trim(); if (!e) return;
    const j = await dismissReminder(e, ev.id);
    if (j.ok) setPlans(p => p.map(x => x.id === ev.id ? j.event : x));
  };

  // Reschedule
  const toggleRes = (ev: PlanEvent) => {
    setResOpen(prev => ({ ...prev, [ev.id]: !prev[ev.id] }));
    setResVals(prev => prev[ev.id] ? prev : { ...prev, [ev.id]: {
      day: ev.day ?? "", window: ev.window ?? "", vibe: ev.vibe ?? "", area: ev.area ?? "", notes: ev.notes ?? ""
    }} );
  };
  const applyRes = async (ev: PlanEvent) => {
    const e = email.trim(); if (!e) return;
    const v = resVals[ev.id] || { day:"", window:"", vibe:"", area:"", notes:"" };
    const j = await reschedulePlan(e, ev.id, {
      day: v.day === "" ? null : v.day, window: v.window === "" ? null : v.window,
      vibe: v.vibe === "" ? null : v.vibe, area: v.area === "" ? null : v.area,
      notes: v.notes === "" ? null : v.notes,
    });
    if (j.ok) { setPlans(p => p.map(x => x.id === ev.id ? j.event : x)); setMsgs(m => [...m, { role:"assistant", text:"Plan updated." }]); setResOpen(prev => ({ ...prev, [ev.id]: false })); }
    else setMsgs(m => [...m, { role:"assistant", text: j.error || "Could not reschedule." }]);
  };

  // Suggest new times
  const askSuggest = async (ev: PlanEvent) => {
    const e = email.trim(); if (!e) { setMsgs(m => [...m, { role:"assistant", text:"Add your email first." }]); return; }
    const base = { day: ev.day, window: ev.window, vibe: ev.vibe, area: ev.area, notes: ev.notes };
    const constraints = {
      yourWindows: (yourWins[ev.id] || "").split(/[;,]+/).map(s => s.trim()).filter(Boolean),
      theirWindows: (theirWins[ev.id] || "").split(/[;,]+/).map(s => s.trim()).filter(Boolean),
      area: ev.area || undefined
    };
    const j = await suggestTimes(e, ev.withName, base, constraints);
    if (j.ok) setTimeSuggests(prev => ({ ...prev, [ev.id]: j.suggestions || [] }));
    else setMsgs(m => [...m, { role:"assistant", text: j.error || "Could not suggest times." }]);
  };
  const applySuggested = async (ev: PlanEvent, s: { day:string; window:string; vibe:string|null; area:string|null }) => {
    const e = email.trim(); if (!e) return;
    const j = await reschedulePlan(e, ev.id, { day: s.day, window: s.window, vibe: s.vibe ?? null, area: s.area ?? null });
    if (j.ok) { setPlans(p => p.map(x => x.id === ev.id ? j.event : x)); setMsgs(m => [...m, { role:"assistant", text:"Plan updated to suggested time." }]); }
  };

  // Score bar
  const ScoreBar = ({ score }: { score: number }) => (
    <View style={{ height: 8, backgroundColor: "#e5e7eb", borderRadius: 999, marginTop: 4 }}>
      <View style={{ height: 8, borderRadius: 999, width: `${Math.max(0, Math.min(100, score))}%`, backgroundColor: "#10b981" }} />
    </View>
  );

  return (
    <View style={{ flex:1, padding:16, gap:12 }}>
      {/* Email remember-me */}
      <View style={{ gap:8 }}>
        <Text style={{ fontSize:16, fontWeight:"600" }}>Your email (to remember you)</Text>
        <TextInput placeholder="you@example.com" value={email} onChangeText={setEmail}
          autoCapitalize="none" keyboardType="email-address"
          style={{ borderWidth:1, borderColor:"#ccc", borderRadius:8, padding:10 }} />
        <TouchableOpacity onPress={preload} style={{ backgroundColor:"#64748b", padding:12, borderRadius:8 }}>
          <Text style={{ color:"white", fontWeight:"600", textAlign:"center" }}>Check My Saved Profile</Text>
        </TouchableOpacity>
      </View>

      {/* Identity & Photo section — keep from previous shift */}

      {/* My Plans (with reminders, reschedule, and NEW suggestions) */}
      <View style={{ gap:8, marginTop:4 }}>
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
                <Text style={{ marginTop:2, color: ev.status === "confirmed" ? "#065f46" : "#991b1b" }}>Status: {ev.status}</Text>

                {/* Reminder row (unchanged) */}
                <View style={{ marginTop:8, gap:6 }}>
                  <Text style={{ fontWeight:"600" }}>Reminder</Text>
                  <View style={{ flexDirection:"row", gap:8, flexWrap:"wrap" }}>
                    <TouchableOpacity onPress={() => clearRem(ev)} style={{ backgroundColor:"#e5e7eb", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}><Text>None</Text></TouchableOpacity>
                    <TouchableOpacity onPress={() => setRem(ev, "30m")} style={{ backgroundColor:"#f3f4f6", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}><Text>30m</Text></TouchableOpacity>
                    <TouchableOpacity onPress={() => setRem(ev, "1h")} style={{ backgroundColor:"#f3f4f6", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}><Text>1h</Text></TouchableOpacity>
                    <TouchableOpacity onPress={() => setRem(ev, "2h")} style={{ backgroundColor:"#f3f4f6", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}><Text>2h</Text></TouchableOpacity>
                    <TouchableOpacity onPress={() => setRem(ev, "1d")} style={{ backgroundColor:"#f3f4f6", paddingVertical:6, paddingHorizontal:10, borderRadius:8 }}><Text>1d</Text></TouchableOpacity>
                  </View>
                  <View style={{ flexDirection:"row", alignItems:"center", gap:8 }}>
                    <Text style={{ color:"#334155" }}>
                      Next: {ev.reminder?.triggerAtUtc ? localTime(ev.reminder.triggerAtUtc) : "—"}{ev.reminder?.dismissed ? " • dismissed" : ""}
                    </Text>
                    {ev.reminder && !ev.reminder.dismissed && (
                      <TouchableOpacity onPress={() => dismissRem(ev)} style={{ backgroundColor:"#fde68a", paddingVertical:4, paddingHorizontal:8, borderRadius:6 }}>
                        <Text>Mark Done</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                {/* Reschedule toggle + form (unchanged) */}
                <View style={{ marginTop:10, gap:8 }}>
                  <TouchableOpacity onPress={() => toggleRes(ev)} style={{ backgroundColor:"#f1f5f9", padding:8, borderRadius:8 }}>
                    <Text style={{ fontWeight:"600" }}>{resOpen[ev.id] ? "Close Reschedule" : "Reschedule"}</Text>
                  </TouchableOpacity>
                  {resOpen[ev.id] && (
                    <View style={{ gap:8, backgroundColor:"#fff", padding:10, borderRadius:8, borderWidth:1, borderColor:"#e5e7eb" }}>
                      <TextInput placeholder="Day (e.g., Fri or Fri/Sat/Sun)" value={resVals[ev.id]?.day ?? ""}
                        onChangeText={(t) => setResVals(p => ({ ...p, [ev.id]: { ...(p[ev.id] || { day:"", window:"", vibe:"", area:"", notes:"" }), day: t } }))}
                        style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:8 }} />
                      <TextInput placeholder="Window (e.g., 6-8 pm)" value={resVals[ev.id]?.window ?? ""}
                        onChangeText={(t) => setResVals(p => ({ ...p, [ev.id]: { ...(p[ev.id] || { day:"", window:"", vibe:"", area:"", notes:"" }), window: t } }))}
                        style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:8 }} />
                      <TextInput placeholder="Vibe (e.g., casual wine)" value={resVals[ev.id]?.vibe ?? ""}
                        onChangeText={(t) => setResVals(p => ({ ...p, [ev.id]: { ...(p[ev.id]||{ day:"", window:"", vibe:"", area:"", notes:"" }), vibe: t } }))}
                        style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:8 }} />
                      <TextInput placeholder="Area (e.g., Deep Ellum)" value={resVals[ev.id]?.area ?? ""}
                        onChangeText={(t) => setResVals(p => ({ ...p, [ev.id]: { ...(p[ev.id]||{ day:"", window:"", vibe:"", area:"", notes:"" }), area: t } }))}
                        style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:8 }} />
                      <TextInput placeholder="Notes (optional)" value={resVals[ev.id]?.notes ?? ""}
                        onChangeText={(t) => setResVals(p => ({ ...p, [ev.id]: { ...(p[ev.id]||{ day:"", window:"", vibe:"", area:"", notes:"" }), notes: t } }))}
                        style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:8 }} />
                      <View style={{ flexDirection:"row", gap:8 }}>
                        <TouchableOpacity onPress={() => applyRes(ev)} style={{ backgroundColor:"#0ea5e9", padding:10, borderRadius:8 }}>
                          <Text style={{ color:"white", fontWeight:"600" }}>Apply</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => setResOpen(prev => ({ ...prev, [ev.id]: false }))} style={{ backgroundColor:"#e5e7eb", padding:10, borderRadius:8 }}>
                          <Text>Cancel</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>

                {/* NEW: Suggest new times (guided) */}
                <View style={{ marginTop:10, gap:6 }}>
                  <Text style={{ fontWeight:"600" }}>Suggest new times</Text>
                  <TextInput
                    placeholder="Your windows (e.g., 6-8 pm; Sat daytime)"
                    value={yourWins[ev.id] ?? ""}
                    onChangeText={(t)=> setYourWins(p => ({ ...p, [ev.id]: t }))}
                    style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:8 }}
                  />
                  <TextInput
                    placeholder="Their windows (optional)"
                    value={theirWins[ev.id] ?? ""}
                    onChangeText={(t)=> setTheirWins(p => ({ ...p, [ev.id]: t }))}
                    style={{ borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:8 }}
                  />
                  <TouchableOpacity onPress={() => askSuggest(ev)} style={{ backgroundColor:"#7c3aed", padding:10, borderRadius:8 }}>
                    <Text style={{ color:"white", fontWeight:"600" }}>Suggest new times</Text>
                  </TouchableOpacity>

                  {Array.isArray(timeSuggests[ev.id]) && timeSuggests[ev.id].length > 0 && (
                    <View style={{ gap:8, marginTop:6 }}>
                      {timeSuggests[ev.id].map((sug, i) => (
                        <View key={i} style={{ backgroundColor:"#fff", borderWidth:1, borderColor:"#e5e7eb", borderRadius:8, padding:10 }}>
                          <Text style={{ fontWeight:"700" }}>{sug.day} • {sug.window}</Text>
                          <Text>{(sug.vibe ?? "—")} • {(sug.area ?? "—")}</Text>
                          <Text style={{ color:"#6b7280", marginTop:4 }}>{sug.why}</Text>
                          <View style={{ flexDirection:"row", gap:8, marginTop:8 }}>
                            <TouchableOpacity onPress={() => applySuggested(ev, sug)} style={{ backgroundColor:"#10b981", padding:8, borderRadius:8 }}>
                              <Text style={{ color:"white", fontWeight:"600" }}>Apply</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => copy(`${sug.day} • ${sug.window} • ${sug.vibe ?? ""} • ${sug.area ?? ""} — ${sug.why}`)}
                              style={{ backgroundColor:"#334155", padding:8, borderRadius:8 }}
                            >
                              <Text style={{ color:"white", fontWeight:"600" }}>Copy</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      ))}
                      <TouchableOpacity
                        onPress={() => {
                          const lines = timeSuggests[ev.id].map(s => `${s.day} • ${s.window} • ${s.vibe ?? ""} • ${s.area ?? ""} — ${s.why}`).join("\n");
                          copy(lines);
                        }}
                        style={{ backgroundColor:"#0f172a", padding:8, borderRadius:8 }}
                      >
                        <Text style={{ color:"white", fontWeight:"600" }}>Copy All</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                {/* Action row */}
                <View style={{ flexDirection:"row", gap:8, marginTop:10, flexWrap:"wrap" }}>
                  <TouchableOpacity onPress={() => copyPlanSummary(ev)} style={{ backgroundColor:"#334155", padding:8, borderRadius:8 }}>
                    <Text style={{ color:"white", fontWeight:"600" }}>Copy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { const url = planGoogleUrl(ev); Linking.openURL(url); }} style={{ backgroundColor:"#22c55e", padding:8, borderRadius:8 }}>
                    <Text style={{ color:"white", fontWeight:"600" }}>Add to Google</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { const url = planAppleUrl(email.trim(), ev.id); Linking.openURL(url); }} style={{ backgroundColor:"#111827", padding:8, borderRadius:8 }}>
                    <Text style={{ color:"white", fontWeight:"600" }}>Add to Apple</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { const url = planIcsUrl(email.trim(), ev.id); Linking.openURL(url); }} style={{ backgroundColor:"#0ea5e9", padding:8, borderRadius:8 }}>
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

      {/* Fast-path / Chat / Suggestions sections remain as in prior shift */}
    </View>
  );
}
