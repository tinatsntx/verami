import { useMemo, useState } from "react";
import { Alert, Button, StyleSheet, Text, TextInput, View } from "react-native";
import { useVoiceCall } from "../hooks/useVoiceCall";

function formatDuration(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

export function VoiceCallPanel({ matchId }: { matchId: string }) {
  const {
    status,
    call,
    duration,
    error,
    feedbackSubmitted,
    reportMessage,
    startCall,
    endCall,
    submitFeedback,
    report
  } = useVoiceCall(matchId);
  const [rating, setRating] = useState(5);
  const [notes, setNotes] = useState("");
  const [reportNotes, setReportNotes] = useState("");

  const isActive = status === "active";
  const showFeedback = status === "ended" && !!call;

  const statusCopy = useMemo(() => {
    switch (status) {
      case "requesting":
        return "Requesting TURN credentials…";
      case "ringing":
        return "Dialing the concierge-approved line…";
      case "active":
        return "On call";
      case "ended":
        return "Call ended";
      default:
        return "Ready to call";
    }
  }, [status]);

  const handleFeedback = async () => {
    try {
      await submitFeedback(rating, notes);
      Alert.alert("Feedback shared", "Thank you for keeping calls safe.");
    } catch (err) {
      Alert.alert("Unable to submit feedback", String(err));
    }
  };

  const handleReport = async () => {
    if (!reportNotes.trim()) {
      Alert.alert("Add context", "Please share a short note for the safety team.");
      return;
    }
    try {
      await report("call_experience", reportNotes.trim());
      setReportNotes("");
      Alert.alert("Report received", "Safety team has been notified.");
    } catch (err) {
      Alert.alert("Unable to report", String(err));
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>Secure voice / video</Text>
      <Text style={styles.copy}>
        Calls never expose phone numbers. We route audio/video through TURN with short-lived credentials.
      </Text>
      {call && (
        <Text style={styles.copy}>Connected to match user ID: {call.peerUserId}</Text>
      )}

      <View style={styles.statusRow}>
        <Text style={styles.statusLabel}>Status:</Text>
        <Text style={styles.statusValue}>{statusCopy}</Text>
      </View>
      {isActive && <Text style={styles.duration}>{formatDuration(duration)}</Text>}

      {error && <Text style={styles.error}>{error}</Text>}

      {status === "idle" && (
        <Button title="Start secure call" onPress={() => startCall()} />
      )}

      {status === "ringing" && (
        <Button title="Cancel" onPress={() => endCall("cancelled")} color="#f97316" />
      )}

      {isActive && (
        <View style={styles.controlsRow}>
          <Button title="End call" onPress={() => endCall("completed")} color="#dc2626" />
          <Button title="Rapid end + report" onPress={() => endCall("cancelled")} color="#7c3aed" />
        </View>
      )}

      {showFeedback && (
        <View style={styles.feedbackCard}>
          <Text style={styles.feedbackTitle}>How was the call?</Text>
          <View style={styles.ratingRow}>
            {[1, 2, 3, 4, 5].map((value) => (
              <Text
                key={value}
                style={value <= rating ? styles.ratingSelected : styles.rating}
                onPress={() => setRating(value)}
              >
                ★
              </Text>
            ))}
          </View>
          <TextInput
            style={styles.input}
            placeholder="Optional notes for concierge safety"
            value={notes}
            onChangeText={setNotes}
            multiline
          />
          <Button title={feedbackSubmitted ? "Feedback sent" : "Submit feedback"} onPress={handleFeedback} disabled={feedbackSubmitted} />
        </View>
      )}

      <View style={styles.feedbackCard}>
        <Text style={styles.feedbackTitle}>Report & block</Text>
        <TextInput
          style={styles.input}
          placeholder="Share what happened"
          value={reportNotes}
          onChangeText={setReportNotes}
          multiline
        />
        <Button title="Send report" onPress={handleReport} />
        {reportMessage && <Text style={styles.reportSuccess}>{reportMessage}</Text>}
      </View>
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
    color: "#6b7280"
  },
  statusRow: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center"
  },
  statusLabel: {
    fontSize: 14,
    color: "#4b5563",
    fontWeight: "500"
  },
  statusValue: {
    fontSize: 14,
    color: "#1f2937"
  },
  duration: {
    fontSize: 24,
    fontWeight: "700",
    letterSpacing: 1,
    color: "#0f172a"
  },
  error: {
    color: "#dc2626",
    fontSize: 13
  },
  controlsRow: {
    flexDirection: "row",
    gap: 12
  },
  feedbackCard: {
    borderWidth: 1,
    borderColor: "#e5e7eb",
    borderRadius: 12,
    padding: 12,
    gap: 8
  },
  feedbackTitle: {
    fontSize: 16,
    fontWeight: "600"
  },
  ratingRow: {
    flexDirection: "row",
    gap: 8
  },
  rating: {
    fontSize: 24,
    color: "#d1d5db"
  },
  ratingSelected: {
    fontSize: 24,
    color: "#fbbf24"
  },
  input: {
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 8,
    padding: 12,
    minHeight: 48,
    textAlignVertical: "top"
  },
  reportSuccess: {
    fontSize: 12,
    color: "#059669"
  }
});
