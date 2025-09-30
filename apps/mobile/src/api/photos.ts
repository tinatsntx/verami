import { API_URL } from "../services/config";

export async function analyzePhotoUrl(imageUrl: string, email?: string) {
  const r = await fetch(`${API_URL}/v1/photos/analyze-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ imageUrl, email }),
  });
  return r.json();
}