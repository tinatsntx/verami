import { describe, expect, it } from "vitest";

import { resolveS3BucketFromUrl, resolveS3EndpointFromUrl, resolveS3RegionFromUrl } from "./s3Endpoint";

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
});
