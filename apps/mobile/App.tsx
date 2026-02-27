import React, { useEffect, useState } from "react";
import { SafeAreaView, Text, View, StyleSheet, ScrollView, TextInput, Switch, Alert, Linking } from "react-native";
import { StatusBar } from "expo-status-bar";
import { OpeningMovesEditor } from "./src/screens/OpeningMovesEditor";
import { MatchDetail } from "./src/screens/MatchDetail";
import { PromptAnswerSheet } from "./src/screens/PromptAnswerSheet";
import { VoiceCallPanel } from "./src/screens/VoiceCallPanel";
import { VerificationFlow } from "./src/screens/VerificationFlow";
import { ProxySessionPanel } from "./src/screens/ProxySessionPanel";
import { ModerationPanel } from "./src/screens/ModerationPanel";
import { fetchFeed, getIncognitoStatus, setIncognito, type ProfileView } from "./src/api/profiles";
import { StakeFlow } from "./src/screens/stakes/StakeFlow";
import ChemistryScan from "./src/screens/ChemistryScan";

type FlagResponse = {
  name: string;
  enabled: boolean;
};

function parseChemistryToken(url: string): string | null {
  const normalized = url.trim();
  if (!normalized.length) {
    return null;
  }
  try {
    const parsed = new URL(normalized);
    const token = parsed.searchParams.get("token")?.trim();
    if (!token?.length) {
      return null;
    }
    const path = `${parsed.hostname}${parsed.pathname}`.toLowerCase();
    if (path.includes("chemistry-scan") || path.includes("mobile/chemistry-scan")) {
      return token;
    }
  } catch {
    // Fall through to regex fallback.
  }
  const match = normalized.match(/(?:chemistry-scan|mobile\/chemistry-scan)[^?]*\?[^#]*\btoken=([^&#]+)/i);
  if (!match?.[1]) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]).trim() || null;
  } catch {
    return match[1].trim() || null;
  }
}

export default function App() {
  const [flags, setFlags] = useState<FlagResponse[]>([]);
  const [matchId, setMatchId] = useState("match_1");
  const [conversationId, setConversationId] = useState("convo_1");
  const [incognitoEnabled, setIncognitoEnabled] = useState(false);
  const [incognitoLoading, setIncognitoLoading] = useState(true);
  const [feedPreview, setFeedPreview] = useState<ProfileView[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [chemistryToken, setChemistryToken] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const setTokenFromUrl = (url: string | null | undefined) => {
      if (!active || typeof url !== "string" || !url.trim().length) {
        return;
      }
      const token = parseChemistryToken(url);
      if (token) {
        setChemistryToken(token);
      }
    };

    void Linking.getInitialURL().then((url) => setTokenFromUrl(url));
    const sub = Linking.addEventListener("url", (event) => setTokenFromUrl(event.url));

    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  useEffect(() => {
    fetch("http://localhost:4000/flags")
      .then((response) => response.json())
      .then((json) => setFlags(json.data ?? []))
      .catch(() => setFlags([]));
  }, []);

  useEffect(() => {
    const loadIncognito = async () => {
      try {
        const status = await getIncognitoStatus();
        setIncognitoEnabled(status);
      } catch (error) {
        console.warn("Failed to load incognito status", error);
      } finally {
        setIncognitoLoading(false);
      }
    };
    void loadIncognito();
  }, []);

  useEffect(() => {
    const loadFeedPreview = async () => {
      setFeedLoading(true);
      try {
        const profiles = await fetchFeed(5);
        setFeedPreview(profiles);
      } catch (error) {
        console.warn("Unable to load feed preview", error);
        setFeedPreview([]);
      } finally {
        setFeedLoading(false);
      }
    };
    void loadFeedPreview();
  }, [incognitoEnabled]);

  const handleIncognitoToggle = async (value: boolean) => {
    const previous = incognitoEnabled;
    setIncognitoEnabled(value);
    setIncognitoLoading(true);
    try {
      const updated = await setIncognito(value);
      setIncognitoEnabled(updated);
    } catch (error) {
      setIncognitoEnabled(previous);
      Alert.alert("Incognito unavailable", String(error));
    } finally {
      setIncognitoLoading(false);
    }
  };

  if (chemistryToken) {
    return (
      <SafeAreaView style={styles.root}>
        <StatusBar style="dark" />
        <ChemistryScan route={{ params: { token: chemistryToken } }} />
      </SafeAreaView>
    );
  }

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

        <View style={styles.section}>
          <Text style={styles.title}>Incognito mode</Text>
          <View style={styles.toggleRow}>
            <Text style={styles.copy}>Hide your profile until you make the first move.</Text>
            <Switch
              value={incognitoEnabled}
              onValueChange={handleIncognitoToggle}
              disabled={incognitoLoading}
            />
          </View>
          <View style={styles.incognitoBanner}>
            <Text style={styles.bannerTitle}>
              {incognitoEnabled ? "Incognito is on" : "Incognito is off"}
            </Text>
            <Text style={styles.bannerCopy}>
              {incognitoEnabled
                ? "You will not appear in browse or search. Anyone you like — or concierge curated matches — will still see you."
                : "Turn this on to stay hidden while browsing. When it’s off, your profile is discoverable as usual."}
            </Text>
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.title}>Feed preview</Text>
          {feedLoading ? (
            <Text style={styles.copy}>Loading feed...</Text>
          ) : feedPreview.length ? (
            feedPreview.map((profile) => (
              <View key={profile.id} style={styles.previewRow}>
                <Text style={styles.previewName}>{profile.displayName ?? "Someone new"}</Text>
                <Text style={styles.previewMeta}>
                  {profile.visibility === "public"
                    ? "Public"
                    : profile.visibility === "liked_by_viewer"
                    ? "You liked this profile"
                    : profile.visibility === "liked_you"
                    ? "They liked you"
                    : "Curated"}
                </Text>
              </View>
            ))
          ) : (
            <Text style={styles.copy}>No profiles yet. Try toggling incognito or sending a like.</Text>
          )}
        </View>

        <ModerationPanel />

        <VoiceCallPanel matchId={matchId} />

        <ProxySessionPanel matchId={matchId} />

        <VerificationFlow />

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
          <Text style={styles.title}>Date Stakes (mobile flow)</Text>
          <Text style={styles.copy}>
            A tiny, refundable hold so both people commit to showing up. Walk through the stake setup and live status
            below.
          </Text>
          <StakeFlow />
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
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16
  },
  incognitoBanner: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#c7d2fe",
    backgroundColor: "#e0e7ff",
    padding: 12,
    gap: 8
  },
  bannerTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#312e81"
  },
  bannerCopy: {
    fontSize: 13,
    color: "#4338ca"
  },
  previewRow: {
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#e5e7eb"
  },
  previewName: {
    fontSize: 15,
    fontWeight: "500",
    color: "#111827"
  },
  previewMeta: {
    fontSize: 13,
    color: "#6b7280"
  },
  input: {
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 8,
    padding: 12
  }
});
