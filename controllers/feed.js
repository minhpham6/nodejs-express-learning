const Post = require("../models/post");
const HttpError = require("../middleware/http-error");
const { uploadImage, removeImage } = require("../cloudinary");

exports.getPosts = async (req, res) => {
  const page = Number(req.query.page ?? 1);
  const perPage = 2;
  if (!Number.isSafeInteger(page) || page < 1)
    throw new HttpError(400, "Invalid page number.");
  const totalItems = await Post.countDocuments();
  const posts = await Post.find()
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * perPage)
    .limit(perPage);
  res.json({
    message: "Fetched posts successfully.",
    posts,
    totalItems,
    totalPages: Math.ceil(totalItems / perPage),
    canEdit: req.app.locals.canEdit,
  });
};

async function findPost(id) {
  const post = await Post.findById(id);
  if (!post) throw new HttpError(404, "Post not found.");
  return post;
}

exports.getPost = async (req, res) => {
  const post = await findPost(req.params.postId);
  res.json({ message: "Post fetched.", post });
};

exports.createPost = async (req, res) => {
  if (!req.file) throw new HttpError(422, "Select an image.");
  const { title, content } = req.body;
  const image = await uploadImage(req.file);
  let post;
  try {
    post = await Post.create({
      title,
      content,
      ...image,
      creator: { name: "Minh" },
    });
  } catch (error) {
    await removeImage(image);
    throw error;
  }
  res.status(201).json({ message: "Post created.", post });
};

exports.updatePost = async (req, res) => {
  const post = await findPost(req.params.postId);
  const oldImage = {
    imageUrl: post.imageUrl,
    imagePublicId: post.imagePublicId,
  };
  const newImage = req.file ? await uploadImage(req.file) : null;
  try {
    post.title = req.body.title;
    post.content = req.body.content;
    if (newImage) Object.assign(post, newImage);
    await post.save();
  } catch (error) {
    if (newImage) await removeImage(newImage);
    throw error;
  }
  if (newImage && newImage.imagePublicId !== oldImage.imagePublicId)
    await removeImage(oldImage);
  res.json({ message: "Post updated.", post });
};

exports.deletePost = async (req, res) => {
  const post = await Post.findByIdAndDelete(req.params.postId);
  if (!post) throw new HttpError(404, "Post not found.");
  await removeImage(post);
  res.json({ message: "Post deleted." });
};
