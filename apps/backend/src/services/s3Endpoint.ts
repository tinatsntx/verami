import type { S3ClientConfig } from "@aws-sdk/client-s3";

export type S3Credentials = { accessKeyId: string; secretAccessKey: string };

export function resolveS3BucketFromUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    const hostParts = host.split(".");
    if (hostParts.length >= 3 && hostParts[1] === "s3") {
      return hostParts[0] || null;
    }
    if (hostParts[0] === "s3") {
      const pathParts = url.pathname.split("/").filter(Boolean);
      if (pathParts.length > 0) {
        return pathParts[0];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveS3RegionFromUrl(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const hostParts = url.hostname.toLowerCase().split(".");
    const firstLabel = hostParts[0] ?? "";
    const dashedS3Match = firstLabel.match(/^s3[.-](.+)$/);
    if (dashedS3Match?.[1]) {
      return dashedS3Match[1];
    }
    const s3Index = hostParts.indexOf("s3");
    if (s3Index >= 0 && hostParts.length > s3Index + 1) {
      const candidate = hostParts[s3Index + 1];
      if (candidate && candidate !== "amazonaws" && candidate !== "dualstack") {
        return candidate;
      }
    }
    if (hostParts[0] === "s3" && hostParts.length > 1 && hostParts[1] !== "amazonaws") {
      return hostParts[1];
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveS3EndpointFromUrl(raw?: string | null, bucketOverride?: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname;
    const bucket = bucketOverride ?? resolveS3BucketFromUrl(raw);
    if (bucket && host.toLowerCase().startsWith(`${bucket.toLowerCase()}.`)) {
      return `${url.protocol}//${host.slice(bucket.length + 1)}`;
    }
    return `${url.protocol}//${host}`;
  } catch {
    return null;
  }
}

type ResolveS3ClientOptionsInput = {
  bucketUrl?: string | null;
  bucket?: string | null;
  region?: string | null;
  endpoint?: string | null;
  credentials?: S3Credentials | null;
  awsRegion?: string | null;
  awsDefaultRegion?: string | null;
};

export function resolveS3ClientOptions({
  bucketUrl,
  bucket,
  region,
  endpoint,
  credentials,
  awsRegion,
  awsDefaultRegion,
}: ResolveS3ClientOptionsInput): Pick<S3ClientConfig, "credentials" | "endpoint" | "followRegionRedirects" | "region"> {
  const resolvedBucket = bucket ?? resolveS3BucketFromUrl(bucketUrl) ?? null;
  const resolvedEndpoint = endpoint ?? resolveS3EndpointFromUrl(bucketUrl, resolvedBucket) ?? undefined;
  const resolvedRegion =
    resolveS3RegionFromUrl(bucketUrl) ?? region ?? awsRegion ?? awsDefaultRegion ?? "us-east-1";

  return {
    region: resolvedRegion,
    credentials: credentials ?? undefined,
    endpoint: resolvedEndpoint,
    followRegionRedirects: true,
  };
}
