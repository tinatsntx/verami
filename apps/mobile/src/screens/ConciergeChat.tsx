import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ScrollView } from "react-native";
import { API_URL } from "../services/config";

type Msg = { role: "user" | "assistant"; text: string };

type Snapshot = Record<string, unknown> | null;

type ApiResponse<T> = { ok: true; reply?: string; snapshot?: T; sessionId?: string } | { ok: false; error?: string };

const ChatBubble = ({ role, text }: Msg) => (
  <View
    style={{
      alignSelf: role === "user" ? "flex-end" : "flex-start",
      backgroundColor: role === "user" ? "#e6f0ff" : "#f2f2f2",
      padding: 10,
      borderRadius: 10,
      marginVertical: 4,
      maxWidth: "90%",
    }}
  >
    <Text>{text}</Text>
  </View>
);

export default function ConciergeChat() {
  const [name, setName] = useState("Tina");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot>(null);

  const pushAssistant = (text: string) => setMsgs((m) => [...m, { role: "assistant", text }]);

  const begin = async () => {
    if (busy) return;
    setBusy(true);
    setMsgs([]);
    setSnapshot(null);
    try {
      const res = await fetch(`${API_URL}/v1/concierge/intake/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const json: ApiResponse<Snapshot> = await res.json();
      if (json.ok && json.sessionId) {
        setSessionId(json.sessionId);
        pushAssistant(json.reply || "Let’s begin.");
      } else {
        setSessionId(null);
        pushAssistant(json.error || "Could not start intake.");
      }
    } catch (error: any) {
      pushAssistant(`Error: ${error?.message || String(error)}`);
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
      const res = await fetch(`${API_URL}/v1/concierge/intake/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, text: userText }),
      });
      const json: ApiResponse<Snapshot> = await res.json();
      if (json.ok) {
        pushAssistant(json.reply || "Got it.");
      } else {
        pushAssistant(json.error || "Hmm, try again in a moment.");
      }
    } catch (error: any) {
      pushAssistant(`Error: ${error?.message || String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!sessionId || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`${API_URL}/v1/concierge/intake/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
      const json: ApiResponse<Record<string, unknown>> = await res.json();
      if (json.ok) {
        setSnapshot(json.snapshot ?? {});
        pushAssistant("Great—profile snapshot built. Ready for matches next.");
      } else {
        pushAssistant(json.error || "Could not build snapshot.");
      }
    } catch (error: any) {
      pushAssistant(`Error: ${error?.message || String(error)}`);
    } finally {
      setBusy(false);
    }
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
          <TouchableOpacity
            onPress={begin}
            style={{ backgroundColor: "#1e90ff", padding: 14, borderRadius: 10 }}
            disabled={busy}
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
            style={{ flex: 1, maxHeight: 280 }}
            data={msgs}
            keyExtractor={(_, index) => String(index)}
            renderItem={({ item }) => <ChatBubble {...item} />}
          />

          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              placeholder="Type your reply…"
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
              <Text style={{ color: "white", fontWeight: "600" }}>Finish & Build Profile</Text>
            </TouchableOpacity>
          </View>

          {snapshot ? (
            <ScrollView contentContainerStyle={{ gap: 6, marginTop: 10 }}>
              <Text style={{ fontWeight: "700" }}>
                Snapshot ready (hidden). Proceed to matches whenever you want.
              </Text>
            </ScrollView>
          ) : null}
        </>
      )}
    </View>
  );
}

