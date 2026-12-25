const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const path = require("node:path");
const feedRouter = require("./routes/feed");
const HttpError = require("./middleware/http-error");

const authRouter = require("./routes/auth");
const User = require("./models/user");
const app = express();
const production = process.env.NODE_ENV === "production";
const origin = production ? process.env.CLIENT_ORIGIN : "http://localhost:5173";
if (production && process.env.RENDER === "true") app.set("trust proxy", 1);

const duration = /^(\d+)([smhd]?)$/.exec(process.env.JWT_EXPIRES_IN ?? "1h");
const seconds =
  duration &&
  Number(duration[1]) * { "": 1, s: 1, m: 60, h: 3600, d: 86400 }[duration[2]];
if (!Number.isSafeInteger(seconds) || seconds < 1)
  throw new Error(
    "Invalid JWT_EXPIRES_IN. Use a positive duration such as 1h.",
  );
app.locals.tokenLifetime = seconds;

app.use((req, res, next) => {
  if (origin && req.get("Origin") === origin) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Access-Control-Allow-Methods", "GET,HEAD,POST,PUT,PATCH,DELETE");
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  }
  res.vary("Origin");
  if (req.method === "OPTIONS") return res.sendStatus(204);

  next();
});

app.get("/health", (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "unavailable",
    mongodb: connected ? "connected" : "disconnected",
  });
});

app.use("/images", express.static(path.join(__dirname, "images")));
app.use("/auth", express.json({ limit: "16kb" }), authRouter);
app.use("/feed", feedRouter);
app.use((req, res) => res.status(404).json({ message: "Route not found." }));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) {
    return res.status(error.status).json({ message: error.message });
  }
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE")
      return res.status(413).json({ message: "Image must be at most 5 MB." });
    return res
      .status(400)
      .json({ message: "Invalid upload. Select a single image." });
  }
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ message: "Invalid request." });
  }
  console.error("Request failed", req.method, req.route?.path);
  res.status(500).json({ message: "Internal server error." });
});

if (require.main === module) {
  if (!process.env.JWT_SECRET?.trim())
    throw new Error(
      "JWT_SECRET is required. Configure it before starting the API.",
    );
  const port = process.env.PORT || 3000;
  mongoose
    .connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME })
    .then(() => User.init())
    .then(() =>
      app.listen(port, () => console.log("Server started on port", port)),
    )
    .catch(() => {
      console.error(
        "MongoDB startup failed. Check connection settings and index permissions.",
      );
      process.exitCode = 1;
      return mongoose.disconnect();
    });
}

module.exports = app;
