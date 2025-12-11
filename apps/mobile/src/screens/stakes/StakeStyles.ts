import { StyleSheet } from "react-native";

export const stakeStyles = StyleSheet.create({
  screen: {
    padding: 16,
    gap: 12,
  },
  card: {
    backgroundColor: "#fff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    padding: 16,
    gap: 10,
  },
  title: {
    fontSize: 20,
    fontWeight: "700",
    color: "#111827",
  },
  subtitle: {
    fontSize: 16,
    color: "#4b5563",
  },
  bullet: {
    fontSize: 14,
    color: "#4b5563",
  },
  pillRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  pill: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#d1d5db",
    backgroundColor: "#f9fafb",
  },
  pillActive: {
    borderColor: "#4f46e5",
    backgroundColor: "#eef2ff",
  },
  pillText: {
    fontSize: 14,
    color: "#111827",
  },
  pillTextActive: {
    color: "#4338ca",
    fontWeight: "600",
  },
  actions: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 4,
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  buttonPrimary: {
    backgroundColor: "#4f46e5",
  },
  buttonSecondary: {
    backgroundColor: "#e5e7eb",
  },
  buttonTextPrimary: {
    color: "#fff",
    fontWeight: "600",
  },
  buttonTextSecondary: {
    color: "#111827",
    fontWeight: "500",
  },
  formLabel: {
    fontSize: 14,
    color: "#374151",
    fontWeight: "600",
  },
  input: {
    borderWidth: 1,
    borderColor: "#d1d5db",
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    backgroundColor: "#fff",
  },
  hint: {
    fontSize: 13,
    color: "#6b7280",
  },
  statusRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#eef2ff",
    color: "#4338ca",
    fontWeight: "600",
  },
  error: {
    color: "#b91c1c",
    fontSize: 13,
  },
});
