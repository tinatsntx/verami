import React, { useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import * as MediaLibrary from "expo-media-library";

import {
  completeChemistryScanSession,
  fetchChemistryScanSession,
  uploadChemistryScanAsset,
} from "../api/chemistry";

type ChemistryScanProps = {
  route?: {
    params?: {
      token?: string;
    };
  };
};

const MAX_UPLOADS = 100;
const PAGE_SIZE = 180;
const MIN_IMAGE_PIXELS = 640 * 640;

function isLikelyScreenshot(asset: MediaLibrary.Asset): boolean {
  const name = (asset.filename ?? "").toLowerCase();
  if (name.includes("screenshot")) {
    return true;
  }
  const subtypes = (asset.mediaSubtypes ?? []) as string[];
  return subtypes.some((entry) => entry.toLowerCase().includes("screenshot"));
}

function isLowQuality(asset: MediaLibrary.Asset): boolean {
  const pixels = Math.max(0, asset.width) * Math.max(0, asset.height);
  return pixels < MIN_IMAGE_PIXELS;
}

function duplicateKey(asset: MediaLibrary.Asset): string {
  const size = asset.fileSize ?? 0;
  const created = asset.creationTime ?? 0;
  const duration = asset.duration ?? 0;
  return `${asset.width}x${asset.height}:${size}:${created}:${duration}:${asset.filename ?? ""}`;
}

async function collectUploadCandidates(maxAssets: number): Promise<{ selected: MediaLibrary.Asset[]; scannedCount: number }> {
  const selected: MediaLibrary.Asset[] = [];
  const seen = new Set<string>();
  let scannedCount = 0;
  let after: string | undefined;
  let hasNextPage = true;

  while (hasNextPage && selected.length < maxAssets) {
    const page = await MediaLibrary.getAssetsAsync({
      first: PAGE_SIZE,
      after,
      mediaType: [MediaLibrary.MediaType.photo],
      sortBy: [MediaLibrary.SortBy.creationTime],
    });

    for (const asset of page.assets) {
      scannedCount += 1;
      if (isLikelyScreenshot(asset) || isLowQuality(asset)) {
        continue;
      }
      const dedupe = duplicateKey(asset);
      if (seen.has(dedupe)) {
        continue;
      }
      seen.add(dedupe);
      selected.push(asset);
      if (selected.length >= maxAssets) {
        break;
      }
    }

    hasNextPage = page.hasNextPage;
    after = page.endCursor ?? undefined;
    if (!after) {
      hasNextPage = false;
    }
  }

  return { selected, scannedCount };
}

export default function ChemistryScan({ route }: ChemistryScanProps) {
  const token = route?.params?.token?.trim() ?? "";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState({
    scanned: 0,
    uploaded: 0,
    total: 0,
  });

  const hasToken = token.length > 0;

  const uploadProgressLabel = useMemo(() => {
    if (progress.total <= 0) {
      return "Waiting to scan your library.";
    }
    return `Uploaded ${progress.uploaded} of ${progress.total} selected photos.`;
  }, [progress.total, progress.uploaded]);

  const startScan = async () => {
    if (!hasToken) {
      setError("This link is missing a Chemistry token. Start from your dashboard QR code.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress({ scanned: 0, uploaded: 0, total: 0 });

    try {
      await fetchChemistryScanSession(token);

      const permission = await MediaLibrary.requestPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Photo library access is required to run Chemistry scan.");
      }

      const { selected, scannedCount } = await collectUploadCandidates(MAX_UPLOADS);
      setProgress({
        scanned: scannedCount,
        uploaded: 0,
        total: selected.length,
      });

      let uploaded = 0;
      for (const asset of selected) {
        await uploadChemistryScanAsset(token, {
          uri: asset.uri,
          filename: asset.filename,
        });
        uploaded += 1;
        setProgress({
          scanned: scannedCount,
          uploaded,
          total: selected.length,
        });
      }

      await completeChemistryScanSession(token, {
        scannedAssets: scannedCount,
        uploadedAssets: uploaded,
      });

      setNotice("Chemistry scan complete. Return to your dashboard to see updated match drops.");
    } catch (scanError) {
      const message = scanError instanceof Error ? scanError.message : "Chemistry scan failed. Please try again.";
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 24, gap: 16 }}>
      <Text style={{ fontSize: 28, fontWeight: "700", color: "#0f172a" }}>Chemistry Scan</Text>
      <Text style={{ color: "#475569", lineHeight: 22 }}>
        With permission, Verami scans selected camera roll photos to extract non-sensitive interest themes and improve curated match drops.
      </Text>
      <Text style={{ color: "#475569", lineHeight: 22 }}>
        We do not infer sensitive traits. Raw photos are deleted after processing by default.
      </Text>

      {!hasToken ? (
        <View style={{ borderRadius: 12, borderWidth: 1, borderColor: "#fecaca", backgroundColor: "#fef2f2", padding: 12 }}>
          <Text style={{ color: "#b91c1c", fontWeight: "600" }}>
            Invalid scan link. Open Chemistry from your dashboard QR code and try again.
          </Text>
        </View>
      ) : null}

      <Pressable
        disabled={busy || !hasToken}
        onPress={() => void startScan()}
        style={{
          borderRadius: 12,
          backgroundColor: busy || !hasToken ? "#94a3b8" : "#4f46e5",
          paddingVertical: 14,
          paddingHorizontal: 16,
          alignItems: "center",
        }}
      >
        <Text style={{ color: "#fff", fontWeight: "700" }}>{busy ? "Scanning..." : "Start Chemistry scan"}</Text>
      </Pressable>

      <View style={{ borderRadius: 12, borderWidth: 1, borderColor: "#e2e8f0", backgroundColor: "#fff", padding: 12, gap: 6 }}>
        <Text style={{ fontWeight: "600", color: "#0f172a" }}>Progress</Text>
        <Text style={{ color: "#475569" }}>{uploadProgressLabel}</Text>
        <Text style={{ color: "#64748b", fontSize: 12 }}>Scanned {progress.scanned} photos from your library.</Text>
        {busy ? <ActivityIndicator size="small" color="#4f46e5" /> : null}
      </View>

      {notice ? (
        <View style={{ borderRadius: 12, borderWidth: 1, borderColor: "#86efac", backgroundColor: "#ecfdf5", padding: 12 }}>
          <Text style={{ color: "#166534", fontWeight: "600" }}>{notice}</Text>
        </View>
      ) : null}
      {error ? (
        <View style={{ borderRadius: 12, borderWidth: 1, borderColor: "#fecaca", backgroundColor: "#fef2f2", padding: 12 }}>
          <Text style={{ color: "#b91c1c", fontWeight: "600" }}>{error}</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}
