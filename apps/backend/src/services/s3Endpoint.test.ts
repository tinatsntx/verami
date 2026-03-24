import { describe, expect, it } from "vitest";

import { resolveS3BucketFromUrl, resolveS3ClientOptions, resolveS3EndpointFromUrl, resolveS3RegionFromUrl } from "./s3Endpoint";

describe("s3Endpoint helpers", () => {
  it("derives bucket, region, and endpoint from a virtual-hosted AWS URL", () => {
    const url = "https://media-bucket.s3.us-west-2.amazonaws.com";

    expect(resolveS3BucketFromUrl(url)).toBe("media-bucket");
    expect(resolveS3RegionFromUrl(url)).toBe("us-west-2");
    expect(resolveS3EndpointFromUrl(url)).toBe("https://s3.us-west-2.amazonaws.com");
  });

  it("keeps a path-style AWS endpoint intact", () => {
    const url = "https://s3.us-west-2.amazonaws.com/media-bucket";

    expect(resolveS3BucketFromUrl(url)).toBe("media-bucket");
    expect(resolveS3RegionFromUrl(url)).toBe("us-west-2");
    expect(resolveS3EndpointFromUrl(url)).toBe("https://s3.us-west-2.amazonaws.com");
  });

  it("strips the bucket subdomain for S3-compatible endpoints", () => {
    const url = "https://media-bucket.nyc3.digitaloceanspaces.com";

    expect(resolveS3BucketFromUrl(url)).toBeNull();
    expect(resolveS3RegionFromUrl(url)).toBeNull();
    expect(resolveS3EndpointFromUrl(url, "media-bucket")).toBe("https://nyc3.digitaloceanspaces.com");
  });

  it("builds client options that follow region redirects", () => {
    expect(
      resolveS3ClientOptions({
        bucketUrl: "https://media-bucket.s3.us-west-2.amazonaws.com",
        credentials: {
          accessKeyId: "key",
          secretAccessKey: "secret",
        },
      }),
    ).toEqual({
      region: "us-west-2",
      endpoint: "https://s3.us-west-2.amazonaws.com",
      credentials: {
        accessKeyId: "key",
        secretAccessKey: "secret",
      },
      followRegionRedirects: true,
    });
  });

  it("prefers explicit endpoint and fallback region values when URL parsing is insufficient", () => {
    expect(
      resolveS3ClientOptions({
        bucket: "media-bucket",
        bucketUrl: "https://cdn.example.com/media-bucket",
        region: "nyc3",
        endpoint: "https://nyc3.digitaloceanspaces.com",
      }),
    ).toEqual({
      region: "nyc3",
      endpoint: "https://nyc3.digitaloceanspaces.com",
      credentials: undefined,
      followRegionRedirects: true,
    });
  });
});
