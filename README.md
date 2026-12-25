# Social Network API

A learning project built with Node.js 24, CommonJS, Express 5, Mongoose, MongoDB, express-validator, Multer and Cloudinary.

## Local setup

Install Node.js 24 and npm. Use a local MongoDB instance or an Atlas development database.

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

Edit the local environment file before running `npm run dev`. The development script uses Node's built-in watch mode and loads `.env`. Restart it after changing environment variables.

| Variable       | Use                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| NODE_ENV       | Only `development` enables writes. Set `production` for the public demo.                                            |
| PORT           | HTTP port, defaults to 3000. Render supplies this value.                                                            |
| MONGODB_URI    | Local MongoDB or Atlas connection string.                                                                           |
| DB_NAME        | Database name for Mongoose.                                                                                         |
| CLOUDINARY_URL | Private SDK URL from Cloudinary for image uploads and cleanup. Omit it on the read-only server.                     |
| CLIENT_ORIGIN  | Exact production frontend origin including HTTPS, without a trailing slash. Development uses http://localhost:5173. |

There is no authentication. Keep the development server private and use a separate dataset for experiments.

## API

- `GET /health` returns 200 when Mongoose is connected and 503 when disconnected. The server begins listening after the initial database connection.
- `GET /feed/posts?page=1` returns two posts per page, newest first, with `totalItems`, `totalPages` and `canEdit`.
- `GET /feed/post/:postId` returns a single post under `post`.
- `POST /feed/post` and `PUT /feed/post/:postId` accept multipart fields `title` and `content` (at least five characters each after trimming). Include one `image` on create. Omit it on update to keep the current image.
- `DELETE /feed/post/:postId` removes the post before cleaning up its image.

Uploads are buffered in memory and limited to JPEG, PNG and WebP up to 5 MB. The API stores the Cloudinary secure URL and public ID. A failed database write triggers cleanup of the new image. If cleanup fails, check the logged public ID against existing posts before manual cleanup.

Legacy paths under `/images` work only where the original files are present. The images directory is ignored by Git. Plan a separate migration for any local images needed in production.

## Render and Atlas

Create an Atlas database user with read access for the demo and allow network access from the backend. Configure a Render web service with Node 24, build command `npm ci`, start command `npm start` and health check path `/health`. Set the production variables in Render. The start command runs `node app.js` using the host environment. Configure the frontend with the Render service URL.

## Checks

Run `npm run lint`, `npm run format` and `npm test`. The Node test suite uses temporary loopback servers and mocks MongoDB and Cloudinary. It does not load the local environment file.
