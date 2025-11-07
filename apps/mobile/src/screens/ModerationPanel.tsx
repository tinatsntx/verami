import React, { useEffect, useState } from "react";
import { View, Text, TextInput, Button, StyleSheet, Alert } from "react-native";
import { moderateText, fetchRiskSummary, blockProfile, submitReport, ModerationDecision } from "../api/moderation";

const VIEWER_ID = "user_a";

export function ModerationPanel() {
  const [draft, setDraft] = useState("");
  const [decision, setDecision] = useState<ModerationDecision | null>(null);
  const [loading, setLoading] = useState(false);
  const [risk, setRisk] = useState<{ score: number; status: string } | null>(null);
  const [blockTarget, setBlockTarget] = useState("user_b");
  const [reportReason, setReportReason] = useState("Unsafe behavior");

  useEffect(() => {
    const loadRisk = async () => {
      try {
        const summary = await fetchRiskSummary(VIEWER_ID);
        setRisk(summary);
      } catch (error) {
        console.warn("risk summary", error);
      }
    };
    void loadRisk();
  }, []);

  const handleModerate = async () => {
    if (!draft.trim()) return;
    setLoading(true);
    try {
      const result = await moderateText(draft, true);
      setDecision(result);
    } catch (error) {
      Alert.alert("Guardrails unavailable", String(error));
    } finally {
      setLoading(false);
    }
  };

  const handleBlock = async () => {
    try {
      await blockProfile(blockTarget, "User requested block from demo panel");
      Alert.alert("Blocked", "We will hide this person across feed and chat.");
    } catch (error) {
      Alert.alert("Unable to block", String(error));
    }
  };

  const handleReport = async () => {
    try {
      await submitReport(blockTarget, reportReason);
      Alert.alert("Report filed", "Safety will auto-review shortly.");
    } catch (error) {
      Alert.alert("Unable to report", String(error));
    }
  };

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>AI guardrails preview</Text>
      <Text style={styles.copy}>Check a message before sending it, and block/report directly from the app.</Text>

      <TextInput
        placeholder="Write your message"
        style={styles.input}
        value={draft}
        onChangeText={setDraft}
        multiline
      />
      <Button title={loading ? "Checking..." : "Run tone + PII check"} onPress={handleModerate} disabled={loading} />

      {decision && (
        <View style={styles.result}>
          <Text style={styles.resultTitle}>Decision: {decision.action.toUpperCase()}</Text>
          <Text style={styles.copy}>Risk: {(decision.riskScore * 100).toFixed(0)}% ({decision.riskStatus})</Text>
          {decision.nudges.map((nudge) => (
            <Text key={nudge} style={styles.nudge}>
              • {nudge}
            </Text>
          ))}
        </View>
      )}

      {risk && (
        <Text style={styles.copy}>
          Your overall risk score: {(risk.score * 100).toFixed(0)}% ({risk.status})
        </Text>
      )}

      <View style={styles.blockGroup}>
        <TextInput
          placeholder="Target user id"
          style={styles.input}
          value={blockTarget}
          onChangeText={setBlockTarget}
        />
        <Button title="Block user" onPress={handleBlock} />
      </View>

      <View style={styles.blockGroup}>
        <TextInput
          placeholder="Report reason"
          style={styles.input}
          value={reportReason}
          onChangeText={setReportReason}
        />
        <Button title="Report user" onPress={handleReport} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#d1d5db",
    padding: 16,
    gap: 12,
    backgroundColor: "#ffffff"
  },
  heading: {
    fontSize: 18,
    fontWeight: "600"
  },
  copy: {
    fontSize: 14,
    color: "#4b5563"
  },
  input: {
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 8,
    padding: 10
  },
  result: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#c7d2fe",
    backgroundColor: "#eef2ff",
    padding: 10,
    gap: 4
  },
  resultTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#312e81"
  },
  nudge: {
    fontSize: 13,
    color: "#4338ca"
  },
  blockGroup: {
    gap: 8
  }
});
