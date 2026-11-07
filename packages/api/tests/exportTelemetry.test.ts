import { createRequire } from "node:module";
import { afterAll, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ exporter: null as any, instrumentation: null as any }));
vi.mock("@opentelemetry/sdk-node", async (original) => {
  const actual = await original<any>();
  const { InMemorySpanExporter, SimpleSpanProcessor } = await import("@opentelemetry/sdk-trace-base");
  return { ...actual, NodeSDK: class extends actual.NodeSDK {
    constructor(options: any) {
      state.exporter = new InMemorySpanExporter();
      super({ ...options, autoDetectResources: false, spanProcessor: new SimpleSpanProcessor(state.exporter) });
    }
  } };
});
vi.mock("@opentelemetry/auto-instrumentations-node", async () => {
  const { HttpInstrumentation } = await import("@opentelemetry/instrumentation-http");
  return { getNodeAutoInstrumentations: (options: any) => {
    // Test client spans are outside the server's trust boundary. Exercise only ingress.
    state.instrumentation = new HttpInstrumentation({ ...options["@opentelemetry/instrumentation-http"], ignoreOutgoingRequestHook: () => true });
    return [state.instrumentation];
  } };
});
import { startTelemetry, shutdownTelemetry } from "../src/telemetry/otel";
import { context, trace } from "@opentelemetry/api";
afterAll(async () => {
  await shutdownTelemetry(); state.instrumentation?.disable(); trace.disable(); context.disable();
});
it("records ordinary HTTP and child spans while suppressing export URL and child spans", async () => {
  await startTelemetry();
  const http = createRequire(__filename)("node:http") as typeof import("node:http");
  const server = http.createServer((_req, res) => {
    trace.getTracer("synthetic-handler").startSpan("handler-child").end();
    res.end("ok");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as import("node:net").AddressInfo;
  const get = (path: string) => new Promise<void>((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: address.port, path }, (response) => { response.resume(); response.on("end", resolve); }).on("error", reject);
  });
  try {
    await get("/health");
    const ordinary = state.exporter.getFinishedSpans();
    expect(ordinary.some((span: any) => span.attributes["http.target"] === "/health")).toBe(true);
    expect(ordinary.some((span: any) => span.name === "handler-child")).toBe(true);
    state.exporter.reset();
    for (const path of ["/v1/account/deletion-export/download/synthetic-private", "/v1/account/DELETION-EXPORT/DOWNLOAD/synthetic-private%E0%A4%A?email=private"]) await get(path);
    expect(state.exporter.getFinishedSpans()).toEqual([]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
