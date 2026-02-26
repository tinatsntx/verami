import React from "react";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import Onboarding from "./screens/Onboarding";
import Home from "./screens/Home";
import ConciergeChat from "./screens/ConciergeChat";
import Match from "./screens/Match";
import IntakeWizard from "./screens/IntakeWizard";
import ChemistryScan from "./screens/ChemistryScan";

const Stack = createNativeStackNavigator();
const linking = {
  prefixes: ["verami://", "https://intake.verami.app", "https://verami.app"],
  config: {
    screens: {
      Onboarding: "onboarding",
      Intake: "intake",
      Home: "home",
      Concierge: "concierge",
      Match: "match",
      ChemistryScan: "chemistry-scan",
    },
  },
};

export default function App() {
  return (
    <NavigationContainer linking={linking}>
      <Stack.Navigator initialRouteName="Onboarding">
        <Stack.Screen
          name="Onboarding"
          component={Onboarding}
          options={{ title: "Welcome" }}
        />
        <Stack.Screen
          name="Intake"
          component={IntakeWizard}
          options={{ title: "Intake" }}
        />
        <Stack.Screen name="Home" component={Home} />
        <Stack.Screen name="Concierge" component={ConciergeChat} />
        <Stack.Screen name="Match" component={Match} />
        <Stack.Screen
          name="ChemistryScan"
          component={ChemistryScan}
          options={{ title: "Chemistry Scan" }}
          initialParams={{ token: "" }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
