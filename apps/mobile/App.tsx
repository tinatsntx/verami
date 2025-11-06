import { useEffect, useState } from "react";
import { SafeAreaView, Text, View, StyleSheet, ScrollView, TextInput } from "react-native";
import { StatusBar } from "expo-status-bar";
import { OpeningMovesEditor } from "./src/screens/OpeningMovesEditor";
import { MatchDetail } from "./src/screens/MatchDetail";
import { PromptAnswerSheet } from "./src/screens/PromptAnswerSheet";

type FlagResponse = {
  name: string;
  enabled: boolean;
};

export default function App() {
  const [flags, setFlags] = useState<FlagResponse[]>([]);
  const [matchId, setMatchId] = useState("match_1");
  const [conversationId, setConversationId] = useState("convo_1");

  useEffect(() => {
    fetch("http://localhost:4000/flags")
      .then((response) => response.json())
      .then((json) => setFlags(json.data ?? []))
      .catch(() => setFlags([]));
  }, []);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.section}>
          <Text style={styles.title}>Feature flags</Text>
          {flags.map((flag) => (
            <Text key={flag.name} style={styles.flagRow}>
              {flag.name}: {flag.enabled ? "on" : "off"}
            </Text>
          ))}
        </View>

        <OpeningMovesEditor />

        <View style={styles.section}>
          <Text style={styles.title}>Match ID</Text>
          <TextInput style={styles.input} value={matchId} onChangeText={setMatchId} />
          <MatchDetail matchId={matchId} />
        </View>

        <View style={styles.section}>
          <Text style={styles.title}>Conversation ID</Text>
          <TextInput style={styles.input} value={conversationId} onChangeText={setConversationId} />
          <PromptAnswerSheet conversationId={conversationId} />
        </View>

        <View style={styles.section}>
          <Text style={styles.title}>Nudges</Text>
          <Text style={styles.copy}>
            We send reminders at T-12h and T-2h if no one speaks up. Keep your opening moves fresh so the timer never
            wins.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#f9fafb"
  },
  scroll: {
    padding: 16,
    gap: 16
  },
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
  flagRow: {
    fontSize: 14,
    color: "#4b5563"
  },
  copy: {
    fontSize: 14,
    color: "#6b7280"
  },
  input: {
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 8,
    padding: 12
  }
});
