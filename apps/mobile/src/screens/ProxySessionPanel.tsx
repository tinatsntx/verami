import { useState } from "react";
import { Alert, Button, StyleSheet, Text, View } from "react-native";
import { createProxySession, deleteProxySession } from "../api/proxy";

type ProxySession = {
  id: string;
  proxyNumber: string;
  smsRelay: boolean;
  voiceRelay: boolean;
  expiresAt: string;
};

export function ProxySessionPanel({ matchId }: { matchId: string }) {
  const [session, setSession] = useState<ProxySession | null>(null);
  const [loading, setLoading] = useState(false);

  const handleStart = async () => {
    setLoading(true);
    try {
      const data = await createProxySession(matchId);
      setSession(data);
    } catch (error) {
      Alert.alert("Unable to start masked session", String(error));
    } finally {
      setLoading(false);
    }
  };

  const handleEnd = async () => {
    if (!session) return;
    setLoading(true);
    try {
      await deleteProxySession(session.id);
      setSession(null);
    } catch (error) {
      Alert.alert("Unable to end session", String(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>Masked SMS & Voice (Twilio Proxy)</Text>
      <Text style={styles.copy}>
        Keep your number private. Twilio routes SMS/calls through a shared proxy number and expires when the match closes.
      </Text>
      {!session ? (
        <Button title="Create proxy session" onPress={handleStart} disabled={loading} />
      ) : (
        <View style={styles.sessionCard}>
          <Text style={styles.copy}>Proxy number: {session.proxyNumber}</Text>
          <Text style={styles.copy}>SMS relay: {session.smsRelay ? "on" : "off"} | Voice relay: {session.voiceRelay ? "on" : "off"}</Text>
          <Text style={styles.meta}>Expires {new Date(session.expiresAt).toLocaleString()}</Text>
          <Button title="End proxy session" onPress={handleEnd} color="#dc2626" disabled={loading} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    padding: 16,
    gap: 12,
    backgroundColor: "#ffffff"
  },
  title: {
    fontSize: 18,
    fontWeight: "600"
  },
  copy: {
    fontSize: 14,
    color: "#4b5563"
  },
  sessionCard: {
    borderWidth: 1,
    borderColor: "#c7d2fe",
    backgroundColor: "#eef2ff",
    borderRadius: 12,
    padding: 12,
    gap: 8
  },
  meta: {
    fontSize: 12,
    color: "#4338ca"
  }
});
