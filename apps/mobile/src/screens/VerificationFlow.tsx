import { useEffect, useState } from "react";
import { Alert, Button, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { fetchBiometricNotice, startVerificationSession, completeVerificationSession } from "../api/idv";

const SAMPLE_DOC = `P<GBRSMITH<<JOHN<<<<<<<<<<<<<<<<<<<<<<<
1234567890GBR6501018M3001012<<<<<<<<<<<<<<04`;

const SAMPLE_EMBEDDING = [0.6, 0.1, 0.2, 0.3, 0.7, 0.5, 0.3, 0.2];

export function VerificationFlow() {
  const [notice, setNotice] = useState("");
  const [consentChecked, setConsentChecked] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [regionCode, setRegionCode] = useState("US");
  const [statusMessage, setStatusMessage] = useState("");
  const [showHumanReview, setShowHumanReview] = useState(false);

  useEffect(() => {
    fetchBiometricNotice().then(setNotice).catch(() => setNotice("Unable to load notice"));
  }, []);

  const handleStart = async () => {
    if (!consentChecked) {
      Alert.alert("Consent required", "Please accept the biometric notice.");
      return;
    }
    try {
      const sessionData = await startVerificationSession(regionCode, "2025-11-06");
      setSession(sessionData);
      setStatusMessage("Upload prompts generated.");
      setShowHumanReview(Boolean(sessionData.requiresHumanReview));
    } catch (error) {
      Alert.alert("Unable to start verification", String(error));
    }
  };

  const handleComplete = async () => {
    if (!session?.sessionId) return;
    try {
      const result = await completeVerificationSession(session.sessionId, {
        document: {
          mrz: SAMPLE_DOC,
          frontQuality: 0.96,
          backQuality: 0.94,
          screenshotConfidence: 0.05,
          printScanConfidence: 0.08,
          docEmbedding: SAMPLE_EMBEDDING
        },
        selfie: {
          embedding: SAMPLE_EMBEDDING,
          passiveLiveness: 0.95,
          activeLiveness: 0.92
        },
        challengeResponses: ["smile", "turn_left"]
      });
      setStatusMessage(`${result.status.toUpperCase()}: ${(result.reasons || []).join(", ") || "Approved"}`);
      setShowHumanReview(Boolean(result.humanReviewRequired));
    } catch (error) {
      Alert.alert("Verification failed", String(error));
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>AI-only ID Verification</Text>
      <ScrollView style={styles.noticeBox}>
        <Text style={styles.notice}>{notice}</Text>
      </ScrollView>
      <View style={styles.checkboxRow}>
        <TextInput
          style={styles.checkbox}
          value={consentChecked ? "☑" : "☐"}
          editable={false}
        />
        <Text style={styles.copy} onPress={() => setConsentChecked((prev) => !prev)}>
          I agree to the Biometric Verification Notice.
        </Text>
      </View>
      <Text style={styles.copy}>Region</Text>
      <TextInput style={styles.input} value={regionCode} onChangeText={(value) => setRegionCode(value.toUpperCase())} />

      <Button title="Start verification" onPress={handleStart} />

      {session && (
        <View style={styles.sessionCard}>
          <Text style={styles.copy}>Session: {session.sessionId}</Text>
          <Text style={styles.copy}>Attempt: {session.attempt}</Text>
          <Text style={styles.copy}>Human review required: {session.requiresHumanReview ? "Yes" : "No"}</Text>
          <Button title="Simulate upload & complete" onPress={handleComplete} />
        </View>
      )}

      {!!statusMessage && <Text style={styles.status}>{statusMessage}</Text>}

      {showHumanReview && (
        <View style={styles.banner}>
          <Text style={styles.bannerTitle}>Request human review</Text>
          <Text style={styles.bannerCopy}>Local regulations require an escalated path. Tap support in the app to continue.</Text>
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
  noticeBox: {
    maxHeight: 120,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    borderRadius: 8,
    padding: 8
  },
  notice: {
    fontSize: 12,
    color: "#4b5563"
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8
  },
  checkbox: {
    width: 28,
    height: 28,
    borderWidth: 1,
    borderColor: "#cbd5f5",
    textAlign: "center",
    textAlignVertical: "center",
    borderRadius: 6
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
  sessionCard: {
    borderWidth: 1,
    borderColor: "#e5e7eb",
    borderRadius: 8,
    padding: 12,
    gap: 6
  },
  status: {
    fontSize: 14,
    fontWeight: "600"
  },
  banner: {
    borderRadius: 10,
    backgroundColor: "#fff7ed",
    padding: 12,
    borderWidth: 1,
    borderColor: "#fdba74"
  },
  bannerTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: "#c2410c",
    marginBottom: 4
  },
  bannerCopy: {
    fontSize: 13,
    color: "#9a3412"
  }
});
