const express = require("express");
const { body, validationResult } = require("express-validator");
const auth = require("../controllers/auth");
const isAuth = require("../middleware/is-auth");
const HttpError = require("../middleware/http-error");
const limits = require("../middleware/limits");
const router = express.Router();

const email = body("email")
  .isString()
  .bail()
  .trim()
  .isEmail()
  .withMessage("Enter a valid email address.")
  .bail()
  .toLowerCase();
const password = body("password")
  .isString()
  .bail()
  .isLength({ min: 8, max: 128 })
  .withMessage("Password must be 8 to 128 characters.");
const name = body("name")
  .isString()
  .bail()
  .trim()
  .isLength({ min: 2, max: 50 })
  .withMessage("Name must be 2 to 50 characters.");

function validate(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty())
    throw new HttpError(
      422,
      errors
        .array()
        .map((e) =>
          e.msg === "Invalid value" ? "Invalid " + e.path + "." : e.msg,
        )
        .join(" "),
    );
  next();
}

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
router.post(
  "/signup",
  limits.signup,
  name,
  email,
  password,
  validate,
  auth.signup,
);
router.post(
  "/login",
  limits.login,
  email,
  body("password").isString().bail().notEmpty().isLength({ max: 128 }),
  validate,
  auth.login,
);
router.get("/me", isAuth, auth.me);
module.exports = router;
