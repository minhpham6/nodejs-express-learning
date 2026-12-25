const argon2 = require("argon2");
const jwt = require("jsonwebtoken");
const User = require("../models/user");
const HttpError = require("../middleware/http-error");

function profile({ _id, name, email }) {
  return { _id, name, email };
}

const hashOptions = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

exports.signup = async (req, res) => {
  const { name, email, password } = req.body;
  const conflict = new HttpError(409, "That email is already registered.");
  if (await User.exists({ email })) throw conflict;
  const hash = await argon2.hash(password, hashOptions);
  try {
    const user = await User.create({ name, email, password: hash });
    res.status(201).json({ message: "Account created.", user: profile(user) });
  } catch (error) {
    if (error.code === 11000) throw conflict;
    throw error;
  }
};

exports.login = async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email }).select("+password");
  // Do comparable password work even when the address is unknown.
  const valid = user ? await argon2.verify(user.password, password) : false;
  if (!user) await argon2.hash(password, hashOptions);
  if (!valid) throw new HttpError(401, "Invalid email or password.");
  const expiresIn = req.app.locals.tokenLifetime;
  const token = jwt.sign({}, process.env.JWT_SECRET, {
    algorithm: "HS256",
    subject: String(user._id),
    expiresIn,
  });
  res.json({
    message: "Login successful.",
    token,
    expiresIn,
    user: profile(user),
  });
};

exports.me = (req, res) => res.json({ user: profile(req.user) });
