import { NodeSDK } from "@opentelemetry/sdk-node";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { Resource } from "@opentelemetry/resources";
import { SemanticResourceAttributes } from "@opentelemetry/semantic-conventions";
import { diag, DiagConsoleLogger, DiagLogLevel } from "@opentelemetry/api";
import { env } from "../config/env";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { ConsoleSpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";

diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.WARN);

let sdk: NodeSDK | undefined;

export async function startTelemetry() {
  if (sdk) {
    return sdk;
  }

  const resource = new Resource({
    [SemanticResourceAttributes.SERVICE_NAME]: "verami-api"
  });

  const exporterUrl = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const traceExporter = exporterUrl
    ? new OTLPTraceExporter({ url: `${exporterUrl.replace(/\/$/, "")}/v1/traces` })
    : new ConsoleSpanExporter();

  sdk = new NodeSDK({
    resource,
    instrumentations: [getNodeAutoInstrumentations()],
    autoDetectResources: true,
    spanProcessor: new SimpleSpanProcessor(traceExporter)
  });

  await sdk.start();
  return sdk;
}

export async function shutdownTelemetry() {
  await sdk?.shutdown();
}
