import pino from "pino";
import { createIdvApp } from "./app";

const logger = pino({ name: "verami-idv" });
const PORT = Number(process.env.IDV_PORT ?? 4100);

createIdvApp().listen(PORT, () => {
  logger.info({ port: PORT }, "IDV service listening");
});
