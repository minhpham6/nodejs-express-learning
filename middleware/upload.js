const multer = require("multer");
const HttpError = require("./http-error");

const types = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 2 },
  fileFilter(req, file, cb) {
    if (!types.includes(file.mimetype))
      return cb(new HttpError(422, "Select a JPEG, PNG or WebP image."));
    cb(null, true);
  },
}).single("image");

module.exports = (req, res, next) => {
  upload(req, res, (error) => {
    if (
      error &&
      !(error instanceof multer.MulterError || error instanceof HttpError)
    ) {
      return next(new HttpError(400, "Invalid multipart request."));
    }
    next(error);
  });
};
