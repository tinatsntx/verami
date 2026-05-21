import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, StyleSheet, Text, View } from "react-native";
import { authHeaders } from "../api/authHeaders";
import { API_URL } from "../services/config";

type MatchResponse = {
  id: string;
  status: string;
  expiresAt: string;
  timerMinutesRemaining: number;
  canExtend: boolean;
};

function formatRemaining(minutes: number) {
  const clamped = Math.max(minutes, 0);
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `${hours}h ${mins}m remaining`;
}

export function MatchDetail({ matchId }: { matchId: string }) {
  const [match, setMatch] = useState<MatchResponse | null>(null);
  const [remainingMinutes, setRemainingMinutes] = useState(0);

  const load = useCallback(async () => {
    const response = await fetch(`${API_URL}/matches/${matchId}`, {
      headers: authHeaders()
    });
    const json = await response.json();
    setMatch(json.data);
    setRemainingMinutes(json.data?.timerMinutesRemaining ?? 0);
  }, [matchId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!match) return;
    setRemainingMinutes(match.timerMinutesRemaining);
    const interval = setInterval(() => {
      setRemainingMinutes((prev) => Math.max(prev - 1, 0));
    }, 60_000);
    return () => clearInterval(interval);
  }, [match]);

  const expiresCopy = useMemo(() => {
    if (!match) return "Loading timer...";
    return formatRemaining(remainingMinutes);
  }, [match, remainingMinutes]);

  const handleExtend = async () => {
    if (!match || !match.canExtend) return;
    try {
      const response = await fetch(`${API_URL}/matches/${match.id}/extend`, {
        method: "POST",
        headers: authHeaders()
      });
      if (!response.ok) {
        const error = await response.json();
        Alert.alert("Extension unavailable", error.error ?? "Try again later.");
        return;
      }
      const json = await response.json();
      setMatch((prev) =>
        prev
          ? {
              ...prev,
              expiresAt: json.data.expiresAt,
              canExtend: false
            }
          : prev
      );
      setRemainingMinutes((prev) => prev + 720);
    } catch (error) {
      Alert.alert("Extension failed", String(error));
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Match detail</Text>
      {match ? (
        <>
          <Text style={styles.status}>Status: {match.status}</Text>
          <Text style={styles.timer}>{expiresCopy}</Text>
          <Button title="Extend +12h" onPress={handleExtend} disabled={!match.canExtend} />
        </>
      ) : (
        <Text style={styles.loading}>Loading match...</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    padding: 16,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    borderRadius: 12,
    gap: 12
  },
  title: {
    fontSize: 18,
    fontWeight: "600"
  },
  status: {
    fontSize: 14,
    color: "#4b5563"
  },
  timer: {
    fontSize: 16,
    fontWeight: "500"
  },
  loading: {
    color: "#9ca3af"
  }
});
