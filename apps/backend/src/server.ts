import "dotenv/config";
import express from "express";
import cors from "cors";

import { router as health } from "./routes/health";
import { router as concierge } from "./routes/concierge";
import { router as matches } from "./routes/matches";
import { router as stakes } from "./routes/stakes";
import { router as feedback } from "./routes/feedback";

const app = express();
app.use(cors());
app.use(express.json());

app.use("/health", health);
app.use("/v1/concierge", concierge);
app.use("/v1/matches", matches);
app.use("/v1", stakes);
app.use("/v1", feedback);

app.get("/", (_req, res) => {
  res.type("text/plain").send("Duet Concierge backend is running. See /health for status.");
});

const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST ?? "0.0.0.0";
app.listen(port, host, () => {
  const displayHost = host === "0.0.0.0" ? "localhost" : host;
  console.log(`[duet] API listening on http://${displayHost}:${port} (bound to ${host})`);
});
