const express = require("express");
const { body, validationResult } = require("express-validator");
const { isObjectIdOrHexString } = require("mongoose");
const router = express.Router();
const upload = require("../middleware/upload");
const HttpError = require("../middleware/http-error");
const isAuth = require("../middleware/is-auth");
const limits = require("../middleware/limits");
const feed = require("../controllers/feed");

router.param("postId", (req, res, next, id) => {
  if (!isObjectIdOrHexString(id)) throw new HttpError(400, "Invalid post ID.");
  next();
});

const validate = [
  body("title").isString().bail().trim().isLength({ min: 5 }),
  body("content").isString().bail().trim().isLength({ min: 5 }),
  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const fields = errors
        .array()
        .map((e) => e.path)
        .join(", ");
      throw new HttpError(
        422,
        "Enter at least 5 characters for: " + fields + ".",
      );
    }
    next();
  },
];

router.get("/posts", feed.getPosts);
router.get("/post/:postId", feed.getPost);
const parsePost = [express.json(), upload, ...validate];
router.post(
  "/post",
  isAuth,
  limits.createPost,
  limits.upload,
  ...parsePost,
  feed.createPost,
);
router.put(
  "/post/:postId",
  isAuth,
  feed.requireOwner,
  limits.upload,
  ...parsePost,
  feed.updatePost,
);
router.delete("/post/:postId", isAuth, feed.requireOwner, feed.deletePost);
module.exports = router;
