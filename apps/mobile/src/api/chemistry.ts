import { API_URL } from "../services/config";

export type ChemistryScanSessionResponse = {
  ok: true;
  status: string;
  expiresAt: string;
  uploadedCount: number;
};

function buildBasePath(token: string): string {
  return `${API_URL.replace(/\/+$/, "")}/api/identity/chemistry/session/${encodeURIComponent(token)}`;
}

async function readJsonOrThrow(response: Response) {
  const text = await response.text();
  const payload = text.length ? JSON.parse(text) : null;
  if (!response.ok) {
    const message =
      typeof payload?.message === "string" && payload.message.length ? payload.message : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return payload;
}

export async function fetchChemistryScanSession(token: string): Promise<ChemistryScanSessionResponse> {
  const response = await fetch(buildBasePath(token), {
    method: "GET",
  });
  return (await readJsonOrThrow(response)) as ChemistryScanSessionResponse;
}

export async function uploadChemistryScanAsset(token: string, asset: { uri: string; filename?: string | null }) {
  const fileName = asset.filename?.trim().length ? asset.filename : `chemistry-${Date.now()}.jpg`;
  const lower = fileName.toLowerCase();
  const mimeType = lower.endsWith(".png") ? "image/png" : lower.endsWith(".webp") ? "image/webp" : "image/jpeg";

  const body = new FormData();
  body.append("file", {
    uri: asset.uri,
    name: fileName,
    type: mimeType,
  } as any);

  const response = await fetch(`${buildBasePath(token)}/upload`, {
    method: "POST",
    body,
  });
  return readJsonOrThrow(response);
}

export async function completeChemistryScanSession(token: string, payload: { scannedAssets: number; uploadedAssets: number }) {
  const response = await fetch(`${buildBasePath(token)}/complete`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(response);
}
