const { Types } = require("mongoose");
const Post = require("../models/post");
const HttpError = require("../middleware/http-error");
const { uploadImage, removeImage } = require("../cloudinary");

// Lean reads preserve legacy creator objects without casting them to user IDs.
async function populateCreators(posts) {
  const linked = [];
  for (const post of posts) {
    if (post.creator instanceof Types.ObjectId) linked.push(post);
    else
      post.creator = {
        name:
          typeof post.creator?.name === "string"
            ? post.creator.name
            : "Unknown author",
      };
  }
  if (linked.length)
    await Post.populate(linked, {
      path: "creator",
      select: "_id name",
      options: { lean: true },
    });
}

exports.getPosts = async (req, res) => {
  const page = Number(req.query.page ?? 1);
  const perPage = 2;
  if (!Number.isSafeInteger(page) || page < 1)
    throw new HttpError(400, "Invalid page number.");
  const totalItems = await Post.countDocuments();
  const posts = await Post.find()
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * perPage)
    .limit(perPage)
    .lean();
  await populateCreators(posts);
  res.json({
    message: "Fetched posts successfully.",
    posts,
    totalItems,
    totalPages: Math.ceil(totalItems / perPage),
  });
};

async function findPost(id) {
  const post = await Post.findById(id).lean();
  if (!post) throw new HttpError(404, "Post not found.");
  return post;
}

exports.getPost = async (req, res) => {
  const post = await findPost(req.params.postId);
  await populateCreators([post]);
  res.json({ message: "Post fetched.", post });
};

exports.requireOwner = async (req, res, next) => {
  const post = await findPost(req.params.postId);
  if (
    !(post.creator instanceof Types.ObjectId) ||
    !post.creator.equals(req.user._id)
  )
    throw new HttpError(403, "Only the author can change this post.");
  req.post = post;
  next();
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
      creator: req.user._id,
    });
  } catch (error) {
    await removeImage(image);
    throw error;
  }
  res.status(201).json({ message: "Post created.", post });
};

exports.updatePost = async (req, res) => {
  const { title, content } = req.body;
  const image = req.file ? await uploadImage(req.file) : null;
  let post;
  try {
    // Reject a concurrent replacement instead of removing the wrong image.
    const filter = { _id: req.params.postId, creator: req.user._id };
    if (image) filter.imageUrl = req.post.imageUrl;
    post = await Post.findOneAndUpdate(
      filter,
      { $set: { title, content, ...image } },
      {
        returnDocument: "after",
        runValidators: true,
      },
    );
    if (!post)
      throw new HttpError(409, "Post changed. Reload the feed and try again.");
  } catch (error) {
    if (image) await removeImage(image);
    throw error;
  }
  if (image && image.imagePublicId !== req.post.imagePublicId)
    await removeImage(req.post);
  res.json({ message: "Post updated.", post });
};

exports.deletePost = async (req, res) => {
  const post = await Post.findOneAndDelete({
    _id: req.params.postId,
    creator: req.user._id,
  });
  if (!post) throw new HttpError(404, "Post not found.");
  await removeImage(post);
  res.json({ message: "Post deleted." });
};
