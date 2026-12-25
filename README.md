# Social Network API

A REST API for a photo feed built with Node.js, CommonJS, Express 5, Mongoose, MongoDB and Cloudinary. Anyone can browse posts. Registered users can publish photos and change their own posts.

## Run locally

Use Node.js 24 or 26 and npm. Prepare a local MongoDB database or an Atlas development database and a Cloudinary account.

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Fill in the variables below, then run `npm run dev`. Node loads `.env` and watches for code changes. Restart after editing environment variables. Check `GET /health` on port 3000.

| Variable       | Configuration                                                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NODE_ENV       | Use `development` locally and `production` on Render. Permissions are identical in both modes.                                                              |
| PORT           | Defaults to 3000. Render provides its own port.                                                                                                             |
| MONGODB_URI    | Connection string for MongoDB. Keep credentials private.                                                                                                    |
| DB_NAME        | Database name for Mongoose.                                                                                                                                 |
| CLOUDINARY_URL | Private Cloudinary SDK URL for uploads and deletion.                                                                                                        |
| CLIENT_ORIGIN  | Exact HTTPS frontend origin in production, without a trailing slash. Development accepts http://localhost:5173.                                             |
| JWT_SECRET     | Required at startup. Generate a private random signing key with at least 32 random bytes using a password manager. Use a separate key for each environment. |
| JWT_EXPIRES_IN | Defaults to `1h`. Accepts positive integer seconds or durations such as `30m`, `1h` or `1d`.                                                                |

## API

Auth requests use JSON. Send `Authorization: Bearer <token>` on protected routes.

| Method and path           | Access    | Behavior                                                                                                                                |
| ------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| POST /auth/signup         | Public    | Accepts name (2–50 characters), email and password (8–128 characters). Returns 201, 409 for a duplicate email or 422 for invalid input. |
| POST /auth/login          | Public    | Accepts email and password. Returns a token, expiresIn in seconds and the user profile. Invalid credentials return 401.                 |
| GET /auth/me              | Signed in | Returns the current profile under user.                                                                                                 |
| GET /feed/posts?page=1    | Public    | Returns posts, totalItems and totalPages. Pages contain two posts, newest first.                                                        |
| GET /feed/post/:postId    | Public    | Returns a single post and author details.                                                                                               |
| POST /feed/post           | Signed in | Creates a post for the authenticated user.                                                                                              |
| PUT /feed/post/:postId    | Author    | Updates title and content. Replacing the image is optional.                                                                             |
| DELETE /feed/post/:postId | Author    | Deletes the post and then attempts to remove its image.                                                                                 |
| GET /health               | Public    | Returns 200 when connected to MongoDB or 503 after disconnection.                                                                       |

Use multipart form data with `title` and `content` (at least five characters each after trimming) and one `image` on creation. JPEG, PNG and WebP are accepted up to 5 MB. Multer buffers uploads in memory. The API checks the MIME type and file signature, then streams the image to Cloudinary. A failed database write triggers cleanup of the new image. Failed cleanup is logged for manual review.

## Identity and ownership

Passwords are hashed with Argon2id. Emails are normalized and indexed uniquely. The API verifies HS256 signatures, expiration and the user ID in the JWT subject. It looks up the account on each protected request. The browser keeps the access token in memory. Logout clears the client session. An issued token remains valid until expiry while its user exists.

New posts reference a User ObjectId. Public author profiles contain only the ID and name. Legacy embedded authors remain readable by name and are excluded from ownership checks. No migration runs at startup. Legacy image paths work only where the original files are available.

Authentication and ownership checks precede image processing. Missing credentials return 401 and non-owners receive 403. Invalid IDs return 400 and missing posts return 404.

Rate limits apply per 15 minutes. Each IP gets five signup attempts and 15 login attempts. Each account gets ten create attempts and 30 combined create/update attempts. Limits include invalid submissions and return 429 when exceeded. Counters are in memory per process and reset on restart.

## Checks

- `npm test` runs HTTP integration tests with Node's test runner, real JWTs and Argon2id, mocked MongoDB and Cloudinary, and no local environment file.
- `npm run lint` runs ESLint.
- `npm run format` runs Prettier.

## Render deployment

Grant the application database user read/write access to its Atlas database, including index creation. Allow network access from Render. Configure a Node web service with `npm ci` as the build command, `npm start` as the start command and `/health` as the health check. Set the production environment variables on Render. Startup waits for MongoDB and the user index.

The app trusts one proxy hop only in production with Render's `RENDER=true` flag. Verify the proxy path and client IP behavior when adding a CDN or another proxy. Configure the Vercel project with the public Render URL and use the Vercel origin for CLIENT_ORIGIN. Keep all credentials on the server.
