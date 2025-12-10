declare module "@verami/idv" {
  export class MockIdvProvider {
    analyze(input: any): Promise<{
      scores: Record<string, number> & { mrzChecksumValid?: boolean };
      reasons: unknown[];
      suspect?: boolean;
    }>;
  }
  export type CaptureBundle = Record<string, unknown>;
}
