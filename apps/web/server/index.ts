import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ExpressAuth } from "@auth/express";

import { authConfig } from "./auth.js";

const app = express();

app.set("trust proxy", 1);

app.use("/api/auth/*", ExpressAuth(authConfig));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, "../dist");

app.use(express.static(distPath, { index: false }));

app.get("*", (_req, res) => {
  res.sendFile(path.join(distPath, "index.html"));
});

const port = Number.parseInt(process.env.PORT ?? "3000", 10);

app.listen(port, () => {
  console.log(`[web] server listening on ${port}`);
});
