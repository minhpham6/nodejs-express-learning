const { rateLimit } = require("express-rate-limit");

function limiter(limit, perAccount = false) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { message: "Too many requests. Please try again later." },
    ...(perAccount ? { keyGenerator: (req) => String(req.user._id) } : {}),
  });
}
exports.signup = limiter(5);
exports.login = limiter(15);
exports.createPost = limiter(10, true);
exports.upload = limiter(30, true);
