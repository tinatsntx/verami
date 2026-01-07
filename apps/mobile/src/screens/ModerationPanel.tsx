import React, { useEffect, useState } from "react";
import { View, Text, TextInput, Button, StyleSheet, Alert, Modal, Pressable } from "react-native";
import { moderateText, fetchRiskSummary, blockProfile, submitReport, ModerationDecision } from "../api/moderation";

const VIEWER_ID = "user_a";

export function ModerationPanel() {
  const [draft, setDraft] = useState("");
  const [decision, setDecision] = useState<ModerationDecision | null>(null);
  const [loading, setLoading] = useState(false);
  const [risk, setRisk] = useState<{ score: number; status: string } | null>(null);
  const [blockTarget, setBlockTarget] = useState("user_b");
  const [reportReason, setReportReason] = useState("UNSAFE_BEHAVIOR");
  const [guardrailOpen, setGuardrailOpen] = useState(false);

  const REPORT_REASONS = [
    { label: "Unsafe behavior", value: "UNSAFE_BEHAVIOR" },
    { label: "Harassment", value: "HARASSMENT" },
    { label: "Job solicitation / recruiting / networking", value: "JOB_SOLICITATION" },
  ];
  const selectedReason =
    REPORT_REASONS.find((reason) => reason.value === reportReason)?.label ?? reportReason;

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
    if (shouldWarnJobSolicitation(draft)) {
      setGuardrailOpen(true);
      return;
    }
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
        <Text style={styles.copy}>Report reason: {selectedReason}</Text>
        <View style={styles.reasonRow}>
          {REPORT_REASONS.map((reason) => (
            <Button
              key={reason.value}
              title={reason.value === reportReason ? `* ${reason.label}` : reason.label}
              onPress={() => setReportReason(reason.value)}
            />
          ))}
        </View>
        <Button title="Report user" onPress={handleReport} />
      </View>

      <Modal visible={guardrailOpen} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Keep it dating-focused</Text>
            <Text style={styles.modalBody}>
              Verami isn't for recruiting, job referrals, or professional networking. Please edit your message to keep it
              about dating.
            </Text>
            <View style={styles.modalActions}>
              <Pressable onPress={() => setGuardrailOpen(false)} style={styles.modalSecondary}>
                <Text style={styles.modalSecondaryText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={() => setGuardrailOpen(false)} style={styles.modalPrimary}>
                <Text style={styles.modalPrimaryText}>Edit message</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function shouldWarnJobSolicitation(text: string) {
  const normalized = text.toLowerCase();
  return (
    /refer me|referral/.test(normalized) ||
    /are you hiring|is your company hiring/.test(normalized) ||
    /recruiter|hiring manager|talent acquisition/.test(normalized) ||
    /connect on linkedin|linkedin/.test(normalized)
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
  },
  reasonRow: {
    gap: 6
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24
  },
  modalCard: {
    backgroundColor: "#ffffff",
    borderRadius: 16,
    padding: 20,
    width: "100%",
    maxWidth: 420,
    gap: 12
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0f172a"
  },
  modalBody: {
    fontSize: 14,
    color: "#475569"
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: 10
  },
  modalPrimary: {
    backgroundColor: "#059669",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10
  },
  modalPrimaryText: {
    color: "#ffffff",
    fontWeight: "600"
  },
  modalSecondary: {
    borderWidth: 1,
    borderColor: "#cbd5f5",
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10
  },
  modalSecondaryText: {
    color: "#334155",
    fontWeight: "600"
  }
});
