export type LaunchGateVariant = "landing" | "default";

export const getLaunchGateVariant = (src: string | null): LaunchGateVariant => {
  return src === "landing" ? "landing" : "default";
};

export const getGateHintMessage = (gate: string | null): string | null => {
  if (gate === "in_pilot" || gate === "zip_in_pilot") {
    return "Looks like you're in range - let's confirm quickly.";
  }
  return null;
};

export const buildLaunchGateNextPath = ({
  src,
  callbackUrl,
}: {
  src: string | null;
  callbackUrl: string | null;
}): string => {
  if (callbackUrl && callbackUrl.startsWith("/")) {
    return callbackUrl;
  }
  const base = "/intake/account";
  if (src === "landing") {
    return `${base}?src=landing`;
  }
  return base;
};
