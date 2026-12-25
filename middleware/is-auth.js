const jwt = require("jsonwebtoken");
const { isObjectIdOrHexString } = require("mongoose");
const User = require("../models/user");
const HttpError = require("./http-error");

module.exports = async function isAuth(req, res, next) {
  const match = /^Bearer ([^\s]+)$/i.exec(req.get("Authorization") || "");
  const unauthorized = new HttpError(401, "Please log in again.");
  if (!match) throw unauthorized;
  let payload;
  try {
    payload = jwt.verify(match[1], process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    });
  } catch {
    throw unauthorized;
  }
  if (
    !Number.isInteger(payload.exp) ||
    typeof payload.sub !== "string" ||
    !isObjectIdOrHexString(payload.sub)
  )
    throw unauthorized;
  const user = await User.findById(payload.sub, "_id name email");
  if (!user) throw unauthorized;
  req.user = user;
  next();
};
