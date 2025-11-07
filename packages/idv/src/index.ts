import pino from "pino";
import { createIdvApp } from "./app";

export * from "./types";
export * from "./plugins/mockProvider";
export * from "./utils/mrz";

const logger = pino({ name: "verami-idv" });
const PORT = Number(process.env.IDV_PORT ?? 4100);

if (require.main === module) {
  createIdvApp().listen(PORT, () => {
    logger.info({ port: PORT }, "IDV service listening");
  });
}
