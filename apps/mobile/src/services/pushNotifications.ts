import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

export async function registerForPushNotificationsAsync(): Promise<string | null> {
  if (!Notifications.isAvailable) {
    return null;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== "granted") {
    return null;
  }

  const token = await Notifications.getExpoPushTokenAsync();
  return token.data ?? null;
}

export async function scheduleLocalNotification(title: string, body: string, secondsFromNow = 5) {
  if (!Notifications.isAvailable) {
    return;
  }
  await Notifications.scheduleNotificationAsync({
    content: { title, body },
    trigger: { seconds: secondsFromNow, channelId: Platform.OS === "android" ? "stakes-default" : undefined },
  });
}

export async function ensureDefaultChannel() {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("stakes-default", {
      name: "Stakes",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
}
