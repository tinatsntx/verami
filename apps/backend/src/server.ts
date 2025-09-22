import "dotenv/config";

import { env } from "@duet/config";

import { createApp } from "./app";
import { router as intake } from "./routes/intake";

const app = createApp();
app.use("/v1/intake", intake);

const port = env.PORT;
const host = process.env.HOST ?? "0.0.0.0";
app.listen(port, host, () => {
  console.log(`[duet] API listening on http://${host}:${port}`);
});
