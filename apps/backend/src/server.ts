import "dotenv/config";

import { env } from "@duet/config";

import { createApp } from "./app";

const app = createApp();

const port = env.PORT;
const host = "127.0.0.1";
app.listen(port, host, () => {
  console.log(`[duet] API listening on http://${host}:${port}`);
});