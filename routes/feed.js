const express = require("express");
const { body, validationResult } = require("express-validator");
const { isObjectIdOrHexString } = require("mongoose");
const router = express.Router();
const upload = require("../middleware/upload");
const HttpError = require("../middleware/http-error");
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
router.post("/post", upload, validate, feed.createPost);
router.put("/post/:postId", upload, validate, feed.updatePost);
router.delete("/post/:postId", feed.deletePost);

module.exports = router;
