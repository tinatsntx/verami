import React from "react";
import { View, Text, Button } from "react-native";

export default function Onboarding({ navigation }: any) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
      <Text style={{ fontSize: 24, fontWeight: "700", marginBottom: 12 }}>Welcome to Verami</Text>
      <Text style={{ textAlign: "center", marginBottom: 24 }}>
        An AI concierge helps you find values-aligned dates and sets up reliable first meetings.
      </Text>
      <Button title="Start Intake" onPress={() => navigation.navigate("Intake") } />
    </View>
  );
}