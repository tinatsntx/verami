import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ScrollView } from "react-native";
import { API_URL } from "../services/config";

type Msg = { role: "user" | "assistant"; text: string };
type Suggestion = { id: string; name: string; age: number; distance_km: number; score: number; brief: string };

export default function ConciergeChat() {
  const [name, setName] = useState("Tina");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<any | null>(null);

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [openers, setOpeners] = useState<Record<string, string[]>>({});
  const [introDrafts, setIntroDrafts] = useState<Record<string, any>>({});

  const begin = async () => {
    if (busy) return;
    setBusy(true);
    setMsgs([]);
    setSnapshot(null);
    setSuggestions([]);
    setOpeners({});
    setIntroDrafts({});
    try {
      const r = await fetch(`${API_URL}/v1/concierge/intake/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const j = await r.json();
      if (j.ok) {
        setSessionId(j.sessionId);
        setMsgs([{ role: "assistant", text: j.reply }]);
      } else {
        setMsgs([{ role: "assistant", text: j.error || "Could not start intake." }]);
      }
    } catch (e: any) {
      setMsgs([{ role: "assistant", text: `Error: ${e.message || String(e)}` }]);
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!sessionId || !input.trim() || busy) return;
    const userText = input.trim();
    setInput("");
    setMsgs((m) => [...m, { role: "user", text: userText }]);
    setBusy(true);
    try {
      const r = await fetch(`${API_URL}/v1/concierge/intake/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, text: userText }),
      });
      const j = await r.json();
      if (j.ok) setMsgs((m) => [...m, { role: "assistant", text: j.reply }]);
      else setMsgs((m) => [...m, { role: "assistant", text: j.error || "Hmm, try again." }]);
    } catch (e: any) {
      setMsgs((m) => [...m, { role: "assistant", text: `Error: ${e.message || String(e)}` }]);
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      const r = await fetch(`${API_URL}/v1/concierge/intake/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const j = await r.json();
      if (j.ok) {
        setSnapshot(j.snapshot);
        setMsgs((m) => [...m, { role: "assistant", text: "Great! Profile snapshot built. Tap 'See Matches' to view suggestions." }]);
      } else {
        setMsgs((m) => [...m, { role: "assistant", text: j.error || "Could not build snapshot." }]);
      }
    } finally {
      setBusy(false);
    }
  };

  const seeMatches = async () => {
    if (!snapshot || busy) return;
    setBusy(true);
    try {
      const r = await fetch(`${API_URL}/v1/matches/suggestions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot, yourName: name }),
      });
      const j = await r.json();
      if (j.ok) setSuggestions(j.suggestions || []);
    } finally {
      setBusy(false);
    }
  };

  const getOpeners = async (s: Suggestion) => {
    const r = await fetch(`${API_URL}/v1/matches/openers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yourName: name, theirName: s.name, brief: s.brief }),
    });
    const j = await r.json();
    setOpeners((prev) => ({ ...prev, [s.id]: j.openers || [] }));
  };

  const draftIntro = async (s: Suggestion) => {
    const r = await fetch(`${API_URL}/v1/matches/intro/draft`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ yourName: name, theirName: s.name, brief: s.brief }),
    });
    const j = await r.json();
    if (j.ok) setIntroDrafts((prev) => ({ ...prev, [s.id]: j.draft }));
  };

  return (
    <View style={{ flex: 1, padding: 16, gap: 12 }}>
      {!sessionId && (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 18, fontWeight: "bold" }}>Concierge Intake</Text>
          <TextInput
            placeholder="Your name"
            value={name}
            onChangeText={setName}
            style={{ borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10 }}
          />
          <TouchableOpacity onPress={begin} style={{ backgroundColor: "#1e90ff", padding: 14, borderRadius: 10 }}>
            <Text style={{ color: "white", textAlign: "center", fontWeight: "600" }}>{busy ? "Starting..." : "Begin"}</Text>
          </TouchableOpacity>
        </View>
      )}

      {!!sessionId && (
        <>
          <FlatList
            style={{ flex: 1, maxHeight: 280 }}
            data={msgs}
            keyExtractor={(_, i) => String(i)}
            renderItem={({ item }) => (
              <View
                style={{
                  alignSelf: item.role === "user" ? "flex-end" : "flex-start",
                  backgroundColor: item.role === "user" ? "#e6f0ff" : "#f2f2f2",
                  padding: 10,
                  borderRadius: 10,
                  marginVertical: 4,
                  maxWidth: "90%",
                }}
              >
                <Text>{item.text}</Text>
              </View>
            )}
          />

          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              placeholder="Type your reply..."
              value={input}
              onChangeText={setInput}
              onSubmitEditing={send}
              style={{ flex: 1, borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10 }}
              editable={!busy}
            />
            <TouchableOpacity onPress={send} disabled={busy} style={{ backgroundColor: "#1e90ff", padding: 12, borderRadius: 10 }}>
              <Text style={{ color: "white", fontWeight: "600" }}>Send</Text>
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
            <TouchableOpacity onPress={finish} disabled={busy || !sessionId} style={{ backgroundColor: "#10b981", padding: 12, borderRadius: 10 }}>
              <Text style={{ color: "white", fontWeight: "600" }}>Finish & Build Profile</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={seeMatches} disabled={busy || !snapshot} style={{ backgroundColor: "#334155", padding: 12, borderRadius: 10 }}>
              <Text style={{ color: "white", fontWeight: "600" }}>See Matches</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {suggestions.length > 0 && (
        <ScrollView contentContainerStyle={{ gap: 12, marginTop: 12 }}>
          <Text style={{ fontSize: 18, fontWeight: "700" }}>Suggestions</Text>
          {suggestions.map((s) => (
            <View key={s.id} style={{ borderWidth: 1, borderColor: "#eee", borderRadius: 10, padding: 12 }}>
              <Text style={{ fontWeight: "700" }}>
                {s.name} - {s.age} - {s.distance_km} km away
              </Text>
              <Text style={{ marginTop: 6 }}>Score: {s.score}/100</Text>
              <Text style={{ marginTop: 6 }}>{s.brief}</Text>

              <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
                <TouchableOpacity onPress={() => getOpeners(s)} style={{ backgroundColor: "#1e90ff", padding: 10, borderRadius: 8 }}>
                  <Text style={{ color: "white", fontWeight: "600" }}>Get 3 Openers</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => draftIntro(s)} style={{ backgroundColor: "#10b981", padding: 10, borderRadius: 8 }}>
                  <Text style={{ color: "white", fontWeight: "600" }}>Draft Intro</Text>
                </TouchableOpacity>
              </View>

              {openers[s.id]?.length ? (
                <View style={{ marginTop: 8, gap: 6 }}>
                  {openers[s.id].map((o, i) => (
                    <View key={i} style={{ backgroundColor: "#f7f7f7", padding: 8, borderRadius: 8 }}>
                      <Text>{o}</Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {introDrafts[s.id] ? (
                <View style={{ marginTop: 8, backgroundColor: "#f0fdf4", padding: 10, borderRadius: 8 }}>
                  <Text style={{ fontWeight: "700" }}>Intro Draft</Text>
                  <Text>Opener: {introDrafts[s.id].opener}</Text>
                  <Text>
                    Plan: {introDrafts[s.id].plan?.day} - {introDrafts[s.id].plan?.window} - {introDrafts[s.id].plan?.vibe} - {introDrafts[s.id].plan?.area}
                  </Text>
                </View>
              ) : null}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}


