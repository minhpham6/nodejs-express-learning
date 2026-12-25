const express = require("express");
const { body } = require("express-validator");
const router = express.Router();
const upload = require("../middleware/upload");
const feedController = require("../controllers/feed");

router.get("/posts", feedController.getPosts);
router.get("/post/:postId", feedController.getPost);

router.post(
  "/post",
  upload.single("image"),
  [
    body("title").trim().isLength({ min: 5 }),
    body("content").trim().isLength({ min: 5 }),
  ],
  feedController.createPost,
);

router.put(
  "/post/:postId",
  upload.single("image"),
  [
    body("title").trim().isLength({ min: 5 }),
    body("content").trim().isLength({ min: 5 }),
  ],
  feedController.updatePost,
);

router.delete("/post/:postId", feedController.deletePost);

module.exports = router;
