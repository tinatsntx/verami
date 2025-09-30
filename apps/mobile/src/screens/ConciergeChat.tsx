import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ScrollView } from "react-native";
import { fetchPreviousByEmail, startIntake, replyIntake, completeIntake } from "../api/concierge";
import { getSuggestions, getOpeners, draftIntro } from "../api/matches";

type Msg = { role: "user" | "assistant"; text: string };
type Suggestion = { id:string; name:string; age:number; distance_km:number; score:number; brief:string };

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

  // NEW: fast-path flag — if we have a saved snapshot and no active session, show the Resume panel
  const hasSavedNoSession = !!snapshot && !sessionId;

  // Simple cross-platform copy helper (web uses navigator.clipboard; native will no-op if unavailable)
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
    } catch {
      setMsgs([{ role:"assistant", text:"Could not check saved profile." }]);
    }
  };

  // Begin always starts/continues a chat (for “Update Profile” too)
  const begin = async () => {
    if (busy) return;
    setBusy(true);
    setMsgs([]); setSuggestions([]); setOpeners({}); setIntroDrafts({});
    try {
      const j = await startIntake(name, email.trim() || undefined);
      if (j.ok) {
        setSessionId(j.sessionId);
        // If they already had a snapshot, we keep it; let them update via chat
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
        // Clear chat session and move to fast-path panel
        setSessionId(null);
        setMsgs(m => [...m, { role:"assistant", text:"Profile saved. Tap ‘See Matches’ to view suggestions." }]);
      } else {
        setMsgs(m => [...m, { role:"assistant", text: j.error || "Could not build snapshot." }]);
      }
    } finally { setBusy(false); }
  };

  const seeMatches = async () => {
    if (!snapshot || busy) return;
    setBusy(true);
    try {
      const j = await getSuggestions(snapshot, name);
      if (j.ok) setSuggestions(j.suggestions || []);
    } finally { setBusy(false); }
  };

  const fetchOpeners = async (s: Suggestion) => {
    const j = await getOpeners(name, s.name, s.brief);
    setOpeners(prev => ({ ...prev, [s.id]: j.openers || [] }));
  };

  const fetchIntro = async (s: Suggestion) => {
    const j = await draftIntro(name, s.name, s.brief);
    if (j.ok) setIntroDrafts(prev => ({ ...prev, [s.id]: j.draft }));
  };

  // Visual score bar component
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

      {/* Fast-path Resume panel (shown when we have saved snapshot and no active chat) */}
      {hasSavedNoSession && (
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

      {/* Begin block (only when no session AND no saved snapshot) */}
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

      {/* Chat area (only when in a session) */}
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

      {/* Suggestions list */}
      {suggestions.length > 0 && (
        <ScrollView contentContainerStyle={{ gap:12, marginTop:12 }}>
          <Text style={{ fontSize:18, fontWeight:"700" }}>Suggestions</Text>
          {suggestions.map(s => (
            <View key={s.id} style={{ borderWidth:1, borderColor:"#eee", borderRadius:10, padding:12 }}>
              <Text style={{ fontWeight:"700" }}>{s.name} • {s.age} • {s.distance_km} km away</Text>
              <Text style={{ marginTop:6 }}>Score: {s.score}/100</Text>
              <ScoreBar score={s.score} />
              <Text style={{ marginTop:6 }}>{s.brief}</Text>

              <View style={{ flexDirection:"row", gap:8, marginTop:10, flexWrap:"wrap" }}>
                <TouchableOpacity onPress={() => fetchOpeners(s)} style={{ backgroundColor:"#1e90ff", padding:10, borderRadius:8 }}>
                  <Text style={{ color:"white", fontWeight:"600" }}>Get 3 Openers</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => fetchIntro(s)} style={{ backgroundColor:"#10b981", padding:10, borderRadius:8 }}>
                  <Text style={{ color:"white", fontWeight:"600" }}>Draft Intro</Text>
                </TouchableOpacity>
              </View>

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

              {introDrafts[s.id] ? (
                <View style={{ marginTop:8, backgroundColor:"#f0fdf4", padding:10, borderRadius:8, gap:6 }}>
                  <Text style={{ fontWeight:"700" }}>Intro Draft</Text>
                  <Text>Opener: {introDrafts[s.id].opener}</Text>
                  <Text>Plan: {introDrafts[s.id].plan?.day} • {introDrafts[s.id].plan?.window} • {introDrafts[s.id].plan?.vibe} • {introDrafts[s.id].plan?.area}</Text>
                  <TouchableOpacity
                    onPress={() => copy(`${introDrafts[s.id].opener} — ${introDrafts[s.id].plan?.day} • ${introDrafts[s.id].plan?.window} • ${introDrafts[s.id].plan?.vibe} • ${introDrafts[s.id].plan?.area}`)}
                    style={{ backgroundColor:"#065f46", padding:10, borderRadius:8 }}
                  >
                    <Text style={{ color:"white", fontWeight:"600" }}>Copy Intro</Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}