import { useState } from "react";
import { Alert, Button, StyleSheet, Text, TextInput, View } from "react-native";
import { authHeaders } from "../api/authHeaders";
import { API_URL } from "../services/config";

export function PromptAnswerSheet({ conversationId }: { conversationId: string }) {
  const [promptId, setPromptId] = useState("");
  const [message, setMessage] = useState("");

  const handleSend = async () => {
    try {
      const response = await fetch(`${API_URL}/conversations/${conversationId}/opening-move`, {
        method: "POST",
        headers: authHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ promptId: promptId || undefined })
      });
      if (!response.ok) {
        const error = await response.json();
        Alert.alert("Opening move blocked", error.error ?? "Try again with an approved prompt.");
        return;
      }
      setMessage("");
      Alert.alert("Opening move sent!", "We'll nudge your match if they go idle.");
    } catch (error) {
      Alert.alert("Unable to send", String(error));
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Prompt answer</Text>
      <TextInput
        style={styles.input}
        placeholder="Prompt ID (optional)"
        value={promptId}
        onChangeText={setPromptId}
      />
      <TextInput
        style={[styles.input, styles.multiline]}
        placeholder="Your opening move"
        value={message}
        multiline
        numberOfLines={3}
        onChangeText={setMessage}
      />
      <Button title="Send opening move" onPress={handleSend} disabled={!message.trim()} />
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
  input: {
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 8,
    padding: 12
  },
  multiline: {
    minHeight: 96,
    textAlignVertical: "top"
  }
});
