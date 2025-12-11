import { Alert, Platform } from "react-native";

/**
 * Lightweight local notification helper.
 * This keeps copy and triggers in one place until a full push pipeline is wired up.
 */
export function notify(title: string, body: string) {
  if (Platform.OS === "web") {
    // eslint-disable-next-line no-console
    console.log(`[notify] ${title}: ${body}`);
    return;
  }

  Alert.alert(title, body);
}

/**
 * Simulates a scheduled reminder. In production, replace with real push scheduling.
 */
export function scheduleReminder(title: string, body: string, delayMs = 5_000) {
  setTimeout(() => notify(title, body), delayMs);
}
