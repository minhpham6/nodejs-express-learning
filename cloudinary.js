const HttpError = require("./middleware/http-error");

function checkImage({ buffer, mimetype }) {
  const jpeg = buffer.subarray(0, 3).toString("hex") === "ffd8ff";
  const png = buffer.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  const webp =
    buffer.toString("latin1", 0, 4) === "RIFF" &&
    buffer.toString("latin1", 8, 12) === "WEBP";
  if (
    (jpeg && ["image/jpeg", "image/jpg"].includes(mimetype)) ||
    (png && mimetype === "image/png") ||
    (webp && mimetype === "image/webp")
  )
    return;
  throw new HttpError(422, "Invalid image. Select a JPEG, PNG or WebP file.");
}

exports.uploadImage = async (file) => {
  checkImage(file);
  if (!process.env.CLOUDINARY_URL)
    throw new HttpError(503, "Image uploads are unavailable.");
  try {
    // The SDK loads CLOUDINARY_URL on first use. Read-only servers never need it.
    const cloudinary = require("cloudinary").v2;
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          resource_type: "image",
          folder: "posts",
          allowed_formats: ["jpg", "jpeg", "png", "webp"],
        },
        (error, image) => (error ? reject(error) : resolve(image)),
      );
      stream.on("error", reject);
      stream.end(file.buffer);
    });
    if (!result?.secure_url || !result.public_id)
      throw new Error("Incomplete upload");
    return { imageUrl: result.secure_url, imagePublicId: result.public_id };
  } catch {
    throw new HttpError(502, "Image upload failed. Please try again.");
  }
};

exports.removeImage = async ({ imageUrl, imagePublicId }) => {
  if (!imagePublicId || !imageUrl?.startsWith("https://res.cloudinary.com/"))
    return;
  try {
    const cloudinary = require("cloudinary").v2;
    const { result } = await cloudinary.uploader.destroy(imagePublicId);
    if (!["ok", "not found"].includes(result))
      throw new Error("Deletion failed");
  } catch {
    // The database operation is already complete. Allow manual cleanup.
    console.warn("Cloudinary cleanup failed for public ID", imagePublicId);
  }
};
