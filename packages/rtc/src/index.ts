import http from "node:http";
import pino from "pino";
import { createRtcApp } from "./app";
import { startSignalingServer } from "./signaling";
import { env } from "./config/env";

const logger = pino({ name: "verami-rtc" });

const app = createRtcApp();
const server = http.createServer(app);
startSignalingServer(server);

server.listen(env.RTC_PORT, () => {
  logger.info({ port: env.RTC_PORT }, "RTC signaling service listening");
});
