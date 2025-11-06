import { useCallback, useEffect, useState } from "react";
import { Alert, Button, FlatList, Text, TextInput, View, StyleSheet } from "react-native";

type OpeningMove = {
  id: string;
  promptText: string;
  idx: number;
};

export function OpeningMovesEditor() {
  const [promptText, setPromptText] = useState("");
  const [moves, setMoves] = useState<OpeningMove[]>([]);
  const [loading, setLoading] = useState(false);

  const loadMoves = useCallback(async () => {
    try {
      const response = await fetch("http://localhost:4000/opening-moves", {
        headers: { Authorization: "Bearer demo-token" }
      });
      const json = await response.json();
      setMoves(json.data ?? []);
    } catch (error) {
      console.warn("Failed to load opening moves", error);
    }
  }, []);

  useEffect(() => {
    void loadMoves();
  }, [loadMoves]);

  const handleSave = async () => {
    if (!promptText.trim()) return;
    setLoading(true);
    try {
      await fetch("http://localhost:4000/opening-moves", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer demo-token"
        },
        body: JSON.stringify({ promptText })
      });
      setPromptText("");
      await loadMoves();
    } catch (error) {
      Alert.alert("Unable to save opening move", String(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Opening moves</Text>
      <Text style={styles.subtitle}>Draft up to three prompts to jump-start conversations.</Text>
      <View style={styles.form}>
        <TextInput
          style={styles.input}
          placeholder="What's a question that shows your vibe?"
          value={promptText}
          onChangeText={setPromptText}
          editable={!loading}
        />
        <Button title="Add prompt" onPress={handleSave} disabled={loading || !promptText.trim()} />
      </View>
      <FlatList
        data={moves}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.promptCard}>
            <Text style={styles.promptText}>{item.promptText}</Text>
            <Text style={styles.promptMeta}>Position #{item.idx + 1}</Text>
          </View>
        )}
        ListEmptyComponent={<Text style={styles.empty}>No opening moves yet.</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: "100%",
    padding: 16,
    gap: 16
  },
  title: {
    fontSize: 20,
    fontWeight: "600"
  },
  subtitle: {
    fontSize: 14,
    color: "#4b5563"
  },
  form: {
    gap: 8
  },
  input: {
    borderColor: "#d1d5db",
    borderWidth: 1,
    borderRadius: 8,
    padding: 12
  },
  promptCard: {
    borderColor: "#e5e7eb",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12
  },
  promptText: {
    fontSize: 16,
    fontWeight: "500"
  },
  promptMeta: {
    marginTop: 4,
    fontSize: 12,
    color: "#9ca3af"
  },
  empty: {
    color: "#9ca3af"
  }
});
