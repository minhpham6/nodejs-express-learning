const { validationResult } = require("express-validator");
const Post = require("../models/post");
const fs = require("node:fs");
const path = require("node:path");

exports.getPosts = (req, res, next) => {
  Post.find()
    .then((posts) => {
      res.status(200).json({
        message: "Fetched posts successfully",
        posts: posts,
      });
    })
    .catch((err) => {
      next(err);
    });
};

exports.getPost = (req, res, next) => {
  const postId = req.params.postId;

  Post.findById(postId)
    .then((post) => {
      if (!post) {
        const error = new Error("Cound not find post!");
        error.statusCode = 404;
        throw error;
      }

      res.status(200).json({
        message: "Post fetched.",
        post: post,
      });
    })
    .catch((err) => {
      next(err);
    });
};

exports.createPost = (req, res, next) => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    const error = new Error("Validation failed!");
    error.statusCode = 422;
    throw error;
  }

  if (!req.file) {
    const error = new Error("No image provided.");
    error.statusCode = 422;
    throw error;
  }

  const title = req.body.title;
  const content = req.body.content;
  const imageUrl = req.file.path.replaceAll("\\", "/");

  Post.create({
    title,
    content,
    imageUrl,
    creator: {
      name: "Minh",
    },
  })
    .then((result) => {
      res.status(201).json({
        message: "Post created",
        post: result,
      });
    })
    .catch((err) => {
      next(err);
    });
};

exports.updatePost = (req, res, next) => {
  const postId = req.params.postId;
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    const error = new Error("Validation failed!");
    error.statusCode = 422;
    throw error;
  }

  const title = req.body.title;
  const content = req.body.content;
  let oldImageUrl;

  Post.findById(postId)
    .then((post) => {
      if (!post) {
        const error = new Error("Could not find post.");
        error.statusCode = 404;
        throw error;
      }

      if (req.file) {
        oldImageUrl = post.imageUrl;
        post.imageUrl = req.file.path.replaceAll("\\", "/");
      }

      post.title = title;
      post.content = content;

      return post.save();
    })
    .then((result) => {
      if (oldImageUrl && oldImageUrl !== "images/screenshot.png") {
        clearImage(oldImageUrl);
      }
      res.status(200).json({
        message: "Post updated!",
        post: result,
      });
    })
    .catch((err) => {
      next(err);
    });
};

function clearImage(filePath) {
  const absolutePath = path.join(__dirname, "..", filePath);

  fs.unlink(absolutePath, (err) => {
    if (err) {
      console.log(err);
    }
  });
}
