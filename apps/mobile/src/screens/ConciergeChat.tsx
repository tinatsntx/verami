// apps/mobile/src/screens/ConciergeChat.tsx
import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList } from "react-native";
import { API_URL } from "../services/config"; // ensure this exports API_URL

type Msg = { role: "user" | "assistant"; text: string };
type MatchCard = {
  id: string;
  name: string;
  age: number;
  pronouns: string;
  city: string;
  neighborhood: string;
  occupation: string;
  tagline: string;
  about: string;
  sharedValues: string[];
  whyItWorks: string;
  conversationStarter: string;
  interests: string[];
  readyFor?: string[];
  headline: string;
};

export default function ConciergeChat() {
  const [name, setName] = useState("Tina");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [matches, setMatches] = useState<MatchCard[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  const resetSessionState = () => {
    setSessionId(null);
    setMsgs([]);
    setMatches([]);
    setSummary(null);
    setInput("");
  };

  const begin = async () => {
    if (busy) return;
    setBusy(true);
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
        setMatches([]);
        setSummary(null);
      }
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
        setSummary(j.summary || null);
        setMatches(Array.isArray(j.matches) ? j.matches : []);
        if (j.summary) {
          setMsgs((m) => [...m, { role: "assistant", text: j.summary }]);
        } else {
          setMsgs((m) => [
            ...m,
            { role: "assistant", text: "I pulled a short list of people for you below." },
          ]);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  const renderMatch = (match: MatchCard) => (
    <View
      key={match.id}
      style={{
        borderWidth: 1,
        borderColor: "#e5e7eb",
        borderRadius: 12,
        padding: 14,
        gap: 8,
        backgroundColor: "#ffffff",
        shadowColor: "#000",
        shadowOpacity: 0.05,
        shadowOffset: { width: 0, height: 1 },
        shadowRadius: 3,
      }}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 18, fontWeight: "600" }}>
          {match.name} - {match.age} - {match.pronouns}
        </Text>
        <Text style={{ color: "#4b5563" }}>{match.city} | {match.neighborhood}</Text>
        <Text style={{ fontStyle: "italic", color: "#1f2937" }}>{match.headline}</Text>
        <Text style={{ color: "#1f2937" }}>{match.occupation}</Text>
      </View>

      <Text style={{ color: "#111827" }}>{match.about}</Text>

      {match.sharedValues?.length > 0 && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {match.sharedValues.map((value) => (
            <View
              key={value}
              style={{
                backgroundColor: "#e0f2fe",
                paddingVertical: 4,
                paddingHorizontal: 8,
                borderRadius: 999,
              }}
            >
              <Text style={{ color: "#0369a1", fontSize: 12 }}>{value}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={{ gap: 4 }}>
        <Text style={{ fontWeight: "600", color: "#0f172a" }}>Why this could work</Text>
        <Text style={{ color: "#1f2937" }}>{match.whyItWorks}</Text>
      </View>

      <View style={{ gap: 4 }}>
        <Text style={{ fontWeight: "600", color: "#0f172a" }}>Start the convo</Text>
        <Text style={{ color: "#1f2937" }}>{match.conversationStarter}</Text>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, padding: 16, gap: 12, backgroundColor: "#f9fafb" }}>
      {!sessionId && (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 18, fontWeight: "bold" }}>Concierge Intake</Text>
          <TextInput
            placeholder="Your name"
            value={name}
            onChangeText={setName}
            style={{ borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10, backgroundColor: "#fff" }}
          />
          <TouchableOpacity
            onPress={() => {
              resetSessionState();
              begin();
            }}
            style={{ backgroundColor: "#1e90ff", padding: 14, borderRadius: 10 }}
          >
            <Text style={{ color: "white", textAlign: "center", fontWeight: "600" }}>
              {busy ? "Starting..." : "Begin"}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {!!sessionId && (
        <>
          <FlatList
            style={{ flex: 1 }}
            data={msgs}
            keyExtractor={(_, i) => String(i)}
            contentContainerStyle={{ paddingBottom: 16, gap: 8 }}
            renderItem={({ item }) => (
              <View
                style={{
                  alignSelf: item.role === "user" ? "flex-end" : "flex-start",
                  backgroundColor: item.role === "user" ? "#e6f0ff" : "#f2f2f2",
                  padding: 10,
                  borderRadius: 10,
                  maxWidth: "90%",
                }}
              >
                <Text>{item.text}</Text>
              </View>
            )}
          />

          {matches.length > 0 && (
            <View style={{ gap: 12 }}>
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 18, fontWeight: "700" }}>Your Match Shortlist</Text>
                {summary && <Text style={{ color: "#1f2937" }}>{summary}</Text>}
              </View>
              <View style={{ gap: 12 }}>
                {matches.map(renderMatch)}
              </View>
            </View>
          )}

          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              placeholder="Type your reply..."
              value={input}
              onChangeText={setInput}
              onSubmitEditing={send}
              editable={!busy}
              style={{ flex: 1, borderWidth: 1, borderColor: "#ccc", borderRadius: 8, padding: 10, backgroundColor: "#fff" }}
            />
            <TouchableOpacity
              onPress={send}
              disabled={busy}
              style={{ backgroundColor: busy ? "#93c5fd" : "#1e90ff", padding: 12, borderRadius: 10 }}
            >
              <Text style={{ color: "white", fontWeight: "600" }}>Send</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={finish}
            disabled={busy}
            style={{
              backgroundColor: busy ? "#a7f3d0" : "#10b981",
              padding: 12,
              borderRadius: 10,
              marginTop: 8,
            }}
          >
            <Text style={{ color: "white", fontWeight: "600", textAlign: "center" }}>
              Finish & See Matches
            </Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}
