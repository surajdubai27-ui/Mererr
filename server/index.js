"use strict";
const cfg = require("./config");
const { createApp, log } = require("./app");
const app = createApp();
app.server.listen(cfg.port, () => log("info", "Pitara server listening", { port: cfg.port, env: cfg.prod ? "production" : "development" }));
process.on("SIGTERM", () => app.close().then(() => process.exit(0)));
process.on("SIGINT", () => app.close().then(() => process.exit(0)));
