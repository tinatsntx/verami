import "dotenv/config";

import { createApp } from "./app";
import { router as verify } from "./routes/verify";
import { router as photos } from "./routes/photos";
import { router as calendar } from "./routes/calendar";
import { mountEmailRoutes } from "./server/authEmail";

const app = createApp();

app.use("/v1/verify", verify);
app.use("/v1/photos", photos);
app.use("/v1/calendar", calendar);

mountEmailRoutes(app);

app.get("/", (_req, res) => {
  res
    .type("text/plain")
    .send("Duet Concierge backend is running. See /health for status.");
});

const port = Number(process.env.PORT) || 4000;
const host = process.env.HOST ?? "0.0.0.0";
app.listen(port, host, () => {
  const displayHost = host === "0.0.0.0" ? "localhost" : host;
  console.log("[duet] API listening on http://" + displayHost + ":" + port + " (bound to " + host + ")");
});

