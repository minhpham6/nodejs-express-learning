const { validationResult } = require("express-validator");
const Post = require("../models/post");

exports.getPosts = (req, res) => {
  res.status(200).json({
    posts: [
      {
        _id: "1",
        title: "First Post",
        content: "This is first post!",
        imageUrl: "image/screenshot.png",
        creator: {
          name: "John Doe",
        },
        createdAt: new Date(),
      },
    ],
  });
};

exports.createPost = (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(422).json({
      message: "Validation fail!",
      errors: errors.array(),
    });
  }

  const title = req.body.title;
  const content = req.body.content;
  
  Post.create({
    title,
    content,
    imageUrl: "image/screenshot.png",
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
      console.log(err);
      res.status(500).json({
        message: "Failed to create post",
      });
    });
};
