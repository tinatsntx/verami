import pino from "pino";
import { createRtcApp } from "./app";

const logger = pino({ name: "verami-rtc" });
const PORT = Number(process.env.RTC_PORT ?? 4200);

createRtcApp().listen(PORT, () => {
  logger.info({ port: PORT }, "RTC signaling service listening");
});
