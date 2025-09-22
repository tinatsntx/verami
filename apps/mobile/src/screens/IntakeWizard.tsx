import React from "react";
import { ActivityIndicator, Platform, SafeAreaView, View } from "react-native";
import { WebView } from "react-native-webview";

import { INTAKE_WEB_URL } from "../services/config";

export default function IntakeWizard() {
  const sourceUri = INTAKE_WEB_URL.endsWith("/intake/account")
    ? INTAKE_WEB_URL
    : `${INTAKE_WEB_URL.replace(/\/$/, "")}/intake/account`;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#ffffff" }}>
      <WebView
        source={{ uri: sourceUri }}
        originWhitelist={["*"]}
        startInLoadingState
        renderLoading={() => (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <ActivityIndicator size="large" color="#2563eb" />
          </View>
        )}
        allowsInlineMediaPlayback
        mixedContentMode="always"
        setSupportMultipleWindows={false}
        incognito={Platform.OS === "android"}
        accessibilityLabel="Duet intake wizard"
      />
    </SafeAreaView>
  );
}