import { NodeSDK } from "@opentelemetry/sdk-node";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { Resource } from "@opentelemetry/resources";
import { SemanticResourceAttributes } from "@opentelemetry/semantic-conventions";
import { diag, DiagConsoleLogger, DiagLogLevel } from "@opentelemetry/api";

diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.WARN);

let sdk: NodeSDK | undefined;

export async function startTelemetry() {
  if (sdk) {
    return sdk;
  }

  const resource = new Resource({
    [SemanticResourceAttributes.SERVICE_NAME]: "verami-api"
  });

  sdk = new NodeSDK({
    resource,
    instrumentations: [getNodeAutoInstrumentations()],
    autoDetectResources: true
  });

  await sdk.start();
  return sdk;
}

export async function shutdownTelemetry() {
  await sdk?.shutdown();
}
