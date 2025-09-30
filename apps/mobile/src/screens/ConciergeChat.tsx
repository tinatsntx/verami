import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ScrollView } from "react-native";
import { API_URL } from "../services/config";

type Msg = { role: "user" | "assistant"; text: string };
type Suggestion = { id: string; name: string; age: number; distance_km: number; score: number; brief: string };

type IntroDraft = { opener: string; plan: { day: string; window: string; vibe: string; area: string } };

const normalizeEmail = (value: string) => value.trim().toLowerCase();

export default function ConciergeChat() {
  const [name, setName] = useState("Tina");
  const [email, setEmail] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<any | null>(null);
  const [snapshotUpdatedAt, setSnapshotUpdatedAt] = useState<string | null>(null);

  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [openers, setOpeners] = useState<Record<string, string[]>>({});
  const [introDrafts, setIntroDrafts] = useState<Record<string, IntroDraft>>({});

  const pushAssistant = (text: string) => {
    if (!text) return;
    setMsgs((prev) => [...prev, { role: "assistant", text }]);
  };

  const pushUser = (text: string) => {
    if (!text) return;
    setMsgs((prev) => [...prev, { role: "user", text }]);
  };

  const resetMatchDetails = () => {
    setSuggestions([]);
    setOpeners({});
    setIntroDrafts({});
  };

  const checkSaved = async () => {
    if (busy) return;
    const trimmed = normalizeEmail(email);
    if (!trimmed) {
      pushAssistant("Enter your email so I can look up your saved profile.");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/v1/concierge/intake/previous`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = await res.json();

      if (data.ok && data.snapshot) {
        setSnapshot(data.snapshot);
        setSnapshotUpdatedAt(data.updatedAt || null);
        if (data.name) {
          setName(data.name);
        }
        resetMatchDetails();
        setSessionId(null);
        setMsgs([{ role: "assistant", text: "Welcome back! Your saved profile is ready. Tap \"See Matches\" or choose \"Begin\" to refresh." }]);
      } else if (data.ok) {
        setSnapshot(null);
        setSnapshotUpdatedAt(null);
        resetMatchDetails();
        setSessionId(null);
        setMsgs([{ role: "assistant", text: "No saved profile found. Start a new intake to build one." }]);
      } else {
        setMsgs([{ role: "assistant", text: data.error || "Could not check for a saved profile." }]);
      }
    } catch (error: any) {
      setMsgs([{ role: "assistant", text: `Lookup error: ${error?.message || String(error)}` }]);
    } finally {
      setBusy(false);
    }
  };

  const begin = async () => {
    if (busy) return;
    const payload: Record<string, unknown> = {};
    if (name.trim().length) {
      payload.name = name.trim();
    }
    const trimmed = normalizeEmail(email);
    if (trimmed) {
      payload.email = trimmed;
    }

    setBusy(true);
    resetMatchDetails();
    setMsgs([]);
    setSessionId(null);
    try {
      const res = await fetch(`${API_URL}/v1/concierge/intake/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) {
        setMsgs([{ role: "assistant", text: data.error || "Could not start intake." }]);
        return;
      }

      setSessionId(data.sessionId);
      setSnapshot(data.savedSnapshot ?? null);
      setSnapshotUpdatedAt(data.savedUpdatedAt || null);

      const initialReply: string | undefined = data.reply;
      const primeMessages: Msg[] = [];
      if (initialReply) {
        primeMessages.push({ role: "assistant", text: initialReply });
      }
      if (data.savedSnapshot) {
        primeMessages.push({
          role: "assistant",
          text: "Welcome back! Your saved profile is loaded. You can tap \"See Matches\" anytime or continue the intake.",
        });
      }
      setMsgs(primeMessages.length ? primeMessages : []);
    } catch (error: any) {
      setMsgs([{ role: "assistant", text: `Error: ${error?.message || String(error)}` }]);
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (!sessionId || !input.trim() || busy) return;
    const userText = input.trim();
    setInput("");
    pushUser(userText);
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/v1/concierge/intake/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, text: userText }),
      });
      const data = await res.json();
      if (data.ok) {
        pushAssistant(data.reply || "Thanks! Share one more detail if you'd like.");
      } else {
        pushAssistant(data.error || "Hmm, that did not go through. Try again.");
      }
    } catch (error: any) {
      pushAssistant(`Reply error: ${error?.message || String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!sessionId || busy) return;
    const payload: Record<string, unknown> = { sessionId };
    const trimmed = normalizeEmail(email);
    if (trimmed) {
      payload.email = trimmed;
    }

    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/v1/concierge/intake/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok) {
        setSnapshot(data.snapshot);
        setSnapshotUpdatedAt(new Date().toISOString());
        resetMatchDetails();
        setSessionId(null);
        pushAssistant('Profile saved. Tap "See Matches" to explore your suggestions.');
      } else {
        pushAssistant(data.error || "Could not finish intake yet.");
      }
    } catch (error: any) {
      pushAssistant(`Finish error: ${error?.message || String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const seeMatches = async () => {
    if (!snapshot || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/v1/matches/suggestions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshot, yourName: name.trim() || "You" }),
      });
      const data = await res.json();
      if (data.ok) {
        setSuggestions(data.suggestions || []);
      } else {
        pushAssistant(data.error || "Could not fetch matches yet.");
      }
    } catch (error: any) {
      pushAssistant(`Matches error: ${error?.message || String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const getOpeners = async (s: Suggestion) => {
    try {
      const res = await fetch(`${API_URL}/v1/matches/openers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ yourName: name.trim() || "You", theirName: s.name, brief: s.brief }),
      });
      const data = await res.json();
      setOpeners((prev) => ({ ...prev, [s.id]: data.openers || [] }));
    } catch (error: any) {
      pushAssistant(`Openers error: ${error?.message || String(error)}`);
    }
  };

  const draftIntro = async (s: Suggestion) => {
    try {
      const res = await fetch(`${API_URL}/v1/matches/intro/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ yourName: name.trim() || "You", theirName: s.name, brief: s.brief }),
      });
      const data = await res.json();
      if (data.ok) {
        setIntroDrafts((prev) => ({ ...prev, [s.id]: data.draft }));
      }
    } catch (error: any) {
      pushAssistant(`Intro draft error: ${error?.message || String(error)}`);
    }
  };

  return (
    <View style={{ flex: 1, padding: 16, gap: 12 }}>
      <View style={{ gap: 8 }}>
        <Text style={{ fontSize: 18, fontWeight: "bold" }}>Concierge Intake</Text>
        <TextInput
          placeholder="Email (optional, saves progress)"
          autoCapitalize="none"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          style={{ borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10 }}
        />
        <TouchableOpacity
          onPress={checkSaved}
          disabled={busy}
          style={{ backgroundColor: "#475569", padding: 12, borderRadius: 10 }}
        >
          <Text style={{ color: "white", textAlign: "center", fontWeight: "600" }}>
            {busy ? "Working..." : "Check My Saved Profile"}
          </Text>
        </TouchableOpacity>
        <TextInput
          placeholder="Your name"
          value={name}
          onChangeText={setName}
          style={{ borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10 }}
        />
        {!sessionId && (
          <TouchableOpacity
            onPress={begin}
            disabled={busy}
            style={{ backgroundColor: "#1e90ff", padding: 14, borderRadius: 10 }}
          >
            <Text style={{ color: "white", textAlign: "center", fontWeight: "600" }}>
              {busy ? "Starting..." : "Begin"}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {!sessionId && snapshot && (
        <TouchableOpacity
          onPress={seeMatches}
          disabled={busy}
          style={{ backgroundColor: "#334155", padding: 12, borderRadius: 10 }}
        >
          <Text style={{ color: "white", textAlign: "center", fontWeight: "600" }}>
            {busy ? "Loading..." : "See Matches"}
          </Text>
        </TouchableOpacity>
      )}

      {snapshotUpdatedAt && (
        <Text style={{ fontSize: 12, color: "#475569" }}>
          Saved snapshot updated at: {new Date(snapshotUpdatedAt).toLocaleString()}
        </Text>
      )}

      {msgs.length > 0 && (
        <FlatList
          style={{ flexGrow: 0, maxHeight: 280 }}
          data={msgs}
          keyExtractor={(_, index) => String(index)}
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
      )}

      {sessionId && (
        <>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              placeholder="Type your reply..."
              value={input}
              onChangeText={setInput}
              onSubmitEditing={send}
              style={{ flex: 1, borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10 }}
              editable={!busy}
            />
            <TouchableOpacity
              onPress={send}
              disabled={busy}
              style={{ backgroundColor: "#1e90ff", padding: 12, borderRadius: 10 }}
            >
              <Text style={{ color: "white", fontWeight: "600" }}>Send</Text>
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
            <TouchableOpacity
              onPress={finish}
              disabled={busy}
              style={{ backgroundColor: "#10b981", padding: 12, borderRadius: 10 }}
            >
              <Text style={{ color: "white", fontWeight: "600" }}>Finish & Save Profile</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={seeMatches}
              disabled={busy || !snapshot}
              style={{ backgroundColor: "#334155", padding: 12, borderRadius: 10 }}
            >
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
                <TouchableOpacity
                  onPress={() => getOpeners(s)}
                  style={{ backgroundColor: "#1e90ff", padding: 10, borderRadius: 8 }}
                >
                  <Text style={{ color: "white", fontWeight: "600" }}>Get 3 Openers</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => draftIntro(s)}
                  style={{ backgroundColor: "#10b981", padding: 10, borderRadius: 8 }}
                >
                  <Text style={{ color: "white", fontWeight: "600" }}>Draft Intro</Text>
                </TouchableOpacity>
              </View>

              {openers[s.id]?.length ? (
                <View style={{ marginTop: 8, gap: 6 }}>
                  {openers[s.id].map((o, index) => (
                    <View key={index} style={{ backgroundColor: "#f7f7f7", padding: 8, borderRadius: 8 }}>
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
