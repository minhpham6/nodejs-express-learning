const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const path = require("node:path");
const feedRouter = require("./routes/feed");
const HttpError = require("./middleware/http-error");

const app = express();
const canEdit = process.env.NODE_ENV === "development";
const origin = canEdit ? "http://localhost:5173" : process.env.CLIENT_ORIGIN;
app.locals.canEdit = canEdit;

app.use((req, res, next) => {
  if (origin && req.get("Origin") === origin) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Access-Control-Allow-Methods", "GET,HEAD,POST,PUT,PATCH,DELETE");
    res.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
  }
  res.vary("Origin");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  if (!canEdit && !["GET", "HEAD"].includes(req.method)) {
    throw new HttpError(403, "This demo is read-only.");
  }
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
app.use("/feed", express.json(), feedRouter);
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
  const port = process.env.PORT || 3000;
  mongoose
    .connect(process.env.MONGODB_URI, { dbName: process.env.DB_NAME })
    .then(() =>
      app.listen(port, () => console.log("Server started on port", port)),
    )
    .catch(() => {
      console.error(
        "MongoDB connection failed. Check database settings and network access.",
      );
      process.exitCode = 1;
    });
}

module.exports = app;
