const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { Writable } = require("node:stream");

delete process.env.CLOUDINARY_URL;
delete process.env.MONGODB_URI;
const mongoose = require("mongoose");
const { randomBytes } = require("node:crypto");
const User = require("./models/user");
const jwt = require("jsonwebtoken");
const argon2 = require("argon2");
process.env.JWT_SECRET = randomBytes(32).toString("hex");
delete process.env.JWT_EXPIRES_IN;
let user, authorization;
const Post = require("./models/post");
const { uploader } = require("cloudinary").v2;
const id = "1234567890abcdef12345678";
const path = "/feed/post/" + id;
const png = Buffer.from("89504e470d0a1a0a00000000", "hex");
const old = {
  imageUrl: "https://res.cloudinary.com/demo/image/upload/old.png",
  imagePublicId: "posts/old",
};
const fresh = {
  imageUrl: "https://res.cloudinary.com/demo/image/upload/new.png",
  imagePublicId: "posts/new",
};
const servers = [];
let dev, prod, calls, post;

async function start(mode) {
  process.env.NODE_ENV = mode;
  delete require.cache[require.resolve("./app")];
  const app = require("./app");
  const server = app.listen(0, "127.0.0.1");
  servers.push(server);
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  return async (
    route,
    method = "GET",
    body,
    headers = ["POST", "PUT", "DELETE"].includes(method) ? authorization : {},
  ) => {
    const res = await fetch(base + route, {
      method,
      body,
      headers,
      signal: AbortSignal.timeout(5000),
    });
    const data = res.status === 204 ? null : await res.json();
    return { status: res.status, headers: res.headers, data };
  };
}
before(async () => {
  process.env.CLIENT_ORIGIN = "https://example.org";
  prod = await start("production");
  dev = await start("development");
});
after(() => {
  for (const server of servers) server.close();
});

function form(bytes = png, type = "image/png", title = " Hello ") {
  const body = new FormData();
  body.set("title", title);
  body.set("content", "My content");
  if (bytes) body.set("image", new Blob([bytes], { type }), "photo");
  return body;
}
function fail() {
  throw new Error("private details");
}

beforeEach((t) => {
  process.env.CLOUDINARY_URL = "mock";
  calls = [];
  user = {
    _id: new mongoose.Types.ObjectId(),
    name: "Minh",
    email: "example@example.com",
  };
  authorization = {
    Authorization:
      "Bearer " +
      jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, {
        expiresIn: 3600,
      }),
  };
  post = { ...old, creator: user._id };
  t.mock.method(User, "findById", async (id) =>
    user._id.equals(id) ? user : null,
  );
  t.mock.method(Post, "findById", () => ({
    lean: async () => (post ? { ...post } : null),
  }));
  t.mock.method(Post, "populate", async (docs, options) => {
    assert.equal(options.select, "_id name");
    for (const doc of docs) doc.creator = { _id: user._id, name: user.name };
  });
  t.mock.method(Post, "findOneAndUpdate", async (filter, update) => {
    assert.equal(filter.creator, user._id);
    calls.push("save");
    return { ...post, ...update.$set };
  });
  t.mock.method(Post, "findOneAndDelete", async (filter) => {
    assert.equal(filter.creator, user._id);
    calls.push("delete");
    return post;
  });
  t.mock.method(Post, "create", async (data) => {
    calls.push("create");
    return data;
  });
  t.mock.method(
    uploader,
    "upload_stream",
    (options, callback) =>
      new Writable({
        write(chunk, encoding, done) {
          calls.push("upload");
          assert.ok(Buffer.isBuffer(chunk));
          callback(null, {
            secure_url: fresh.imageUrl,
            public_id: fresh.imagePublicId,
          });
          done();
        },
      }),
  );
  t.mock.method(uploader, "destroy", async (key) => {
    calls.push(key);
    return { result: "ok" };
  });
});

test("CORS and preflight", async () => {
  for (const [client, origin] of [
    [dev, "http://localhost:5173"],
    [prod, "https://example.org"],
  ]) {
    const res = await client(path, "OPTIONS", undefined, { origin });
    assert.equal(res.status, 204);
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
    assert.equal(
      (
        await client(path, "GET", undefined, {
          origin: "https://other.example",
        })
      ).headers.get("access-control-allow-origin"),
      null,
    );
  }
});
test("health reflects database state", async (t) => {
  const connection = mongoose.connection;
  assert.equal((await prod("/health")).status, 503);
  Object.defineProperty(connection, "readyState", {
    value: 1,
    configurable: true,
  });
  t.after(() => {
    delete connection.readyState;
  });
  assert.equal((await prod("/health")).status, 200);
});
test("pagination, permissions and detail response", async (t) => {
  t.mock.method(Post, "countDocuments", async () => 5);
  t.mock.method(Post, "find", () => ({
    sort(order) {
      assert.deepEqual(order, { createdAt: -1, _id: -1 });
      return this;
    },
    skip(n) {
      assert.equal(n, 2);
      return this;
    },
    limit(n) {
      assert.equal(n, 2);
      return this;
    },
    lean() {
      return [{ ...post }];
    },
  }));
  for (const client of [dev, prod]) {
    const { data } = await client("/feed/posts?page=2");
    assert.equal(data.totalItems, 5);
    assert.equal(data.totalPages, 3);
    const expected = {
      ...old,
      creator: { name: user.name, _id: String(user._id) },
    };
    assert.deepEqual(data.posts, [expected]);
    assert.deepEqual((await client(path)).data.post, expected);
  }
  assert.equal((await dev("/feed/posts?page=0")).status, 400);
});
test("invalid and missing posts", async () => {
  assert.equal((await dev("/feed/post/bad")).status, 400);
  post = null;
  assert.equal((await dev(path)).status, 404);
  assert.equal((await dev(path, "PUT", form())).status, 404);
  assert.equal((await dev(path, "DELETE")).status, 404);
  assert.deepEqual(calls, []);
});
test("reject invalid fields, missing, fake, oversized and unsupported files before upload", async () => {
  for (const body of [
    form(null),
    form(png, "image/png", "x"),
    form(png, "image/gif"),
    form(Buffer.from("bad")),
  ]) {
    const res = await dev("/feed/post", "POST", body);
    assert.equal(res.status, 422);
    assert.ok(res.data.message);
  }
  assert.equal(
    (await dev("/feed/post", "POST", form(Buffer.alloc(5 * 1024 * 1024 + 1))))
      .status,
    413,
  );
  assert.deepEqual(calls, []);
});
test("create saves Cloudinary fields", async () => {
  const { data, status } = await dev("/feed/post", "POST", form());
  assert.equal(status, 201);
  assert.equal(data.post.title, "Hello");
  assert.equal(data.post.imageUrl, fresh.imageUrl);
  assert.equal(data.post.imagePublicId, fresh.imagePublicId);
  assert.deepEqual(calls, ["upload", "create"]);
});
test("upload error does not expose details or write", async () => {
  uploader.upload_stream.mock.mockImplementation(fail);
  const res = await dev("/feed/post", "POST", form());
  assert.equal(res.status, 502);
  assert.doesNotMatch(JSON.stringify(res.data), /private details/);
  assert.deepEqual(calls, []);
});
test("create failure rolls back upload and masks errors", async () => {
  Post.create.mock.mockImplementation(fail);
  const res = await dev("/feed/post", "POST", form());
  assert.equal(res.status, 500);
  assert.deepEqual(res.data, { message: "Internal server error." });
  assert.deepEqual(calls, ["upload", "posts/new"]);
});
test("update keeps old image without file", async () => {
  const { data } = await dev(path, "PUT", form(null));
  assert.equal(data.post.imageUrl, old.imageUrl);
  assert.deepEqual(calls, ["save"]);
});
test("update removes old image only after save", async () => {
  const { data } = await dev(path, "PUT", form());
  assert.equal(data.post.imagePublicId, fresh.imagePublicId);
  assert.deepEqual(calls, ["upload", "save", "posts/old"]);
});
test("failed update removes new image only", async () => {
  Post.findOneAndUpdate.mock.mockImplementation(fail);
  assert.equal((await dev(path, "PUT", form())).status, 500);
  assert.deepEqual(calls, ["upload", "posts/new"]);
});
test("delete skips default, external and legacy images", async () => {
  for (post of [
    { imageUrl: "images/screenshot.png" },
    { ...old, imageUrl: "https://example.org/photo.jpg" },
    { imageUrl: old.imageUrl },
  ]) {
    post.creator = user._id;
    assert.equal((await dev(path, "DELETE")).status, 200);
  }
  assert.deepEqual(calls, ["delete", "delete", "delete"]);
});
test("delete succeeds even if cleanup fails", async (t) => {
  t.mock.method(console, "warn", () => {});
  uploader.destroy.mock.mockImplementation((key) => {
    calls.push(key);
    fail();
  });
  assert.equal((await dev(path, "DELETE")).status, 200);
  assert.deepEqual(calls, ["delete", "posts/old"]);
  assert.equal(console.warn.mock.callCount(), 1);
});

test("JPEG, JPG and WebP headers are accepted", async () => {
  for (const [type, bytes] of [
    ["image/jpeg", Buffer.from("ffd8ff", "hex")],
    ["image/jpg", Buffer.from("ffd8ff", "hex")],
    ["image/webp", Buffer.from("RIFF0000WEBP")],
  ]) {
    assert.equal(
      (await dev("/feed/post", "POST", form(bytes, type))).status,
      201,
    );
  }
});
test("failed database delete leaves the image alone", async () => {
  Post.findOneAndDelete.mock.mockImplementation(fail);
  assert.equal((await dev(path, "DELETE")).status, 500);
  assert.deepEqual(calls, []);
});
test("missing Cloudinary configuration prevents uploads", async () => {
  delete process.env.CLOUDINARY_URL;
  assert.equal((await dev("/feed/post", "POST", form())).status, 503);
  assert.deepEqual(calls, []);
});
test("unauthenticated writes fail before multipart parsing", async () => {
  for (const method of ["POST", "PUT", "DELETE"]) {
    const res = await prod(
      method === "POST" ? "/feed/post" : path,
      method,
      form(png, "text/plain"),
      {},
    );
    assert.equal(res.status, 401);
  }
  assert.deepEqual(calls, []);
});

test("production supports authenticated CRUD and public reads", async () => {
  const created = await prod("/feed/post", "POST", form());
  assert.equal(created.status, 201);
  assert.equal(created.data.post.creator, String(user._id));
  assert.equal((await prod(path)).status, 200);
  assert.equal((await prod(path, "PUT", form(null))).status, 200);
  assert.equal((await prod(path, "DELETE")).status, 200);
  assert.deepEqual(calls, ["upload", "create", "save", "delete", "posts/old"]);
});

test("other accounts cannot change posts or trigger uploads", async () => {
  post.creator = new mongoose.Types.ObjectId();
  for (const method of ["PUT", "DELETE"]) {
    assert.equal((await prod(path, method, form())).status, 403);
    assert.equal(
      (await prod(path, method, form(png, "text/plain"))).status,
      403,
    );
  }
  assert.deepEqual(calls, []);
});

test("legacy authors remain public without granting ownership by name or embedded ID", async () => {
  post.creator = { name: user.name, email: user.email, _id: user._id };
  const res = await prod(path);
  assert.deepEqual(res.data.post.creator, { name: user.name });
  assert.equal((await prod(path, "PUT", form())).status, 403);
  assert.equal((await prod(path, "DELETE")).status, 403);
  assert.deepEqual(calls, []);
});

test("post creation quota rejects before upload and is scoped to the user", async () => {
  for (let i = 0; i < 10; i++)
    assert.equal((await dev("/feed/post", "POST", form())).status, 201);
  assert.equal((await dev("/feed/post", "POST", form())).status, 429);
  assert.equal(uploader.upload_stream.mock.callCount(), 10);
});

test("reject client supplied ownership and image fields", async () => {
  const res = await dev(
    path,
    "PUT",
    JSON.stringify({
      title: "Hello",
      content: "World",
      creator: id,
      imagePublicId: "someone/else",
      imageUrl: "bad",
    }),
    { ...authorization, "content-type": "application/json" },
  );
  assert.equal(res.status, 200);
  assert.equal(res.data.post.creator, String(user._id));
  assert.equal(res.data.post.imagePublicId, old.imagePublicId);
  assert.deepEqual(calls, ["save"]);
});

test("concurrent replacement rolls back only the new image", async () => {
  Post.findOneAndUpdate.mock.mockImplementation(async () => null);
  assert.equal((await prod(path, "PUT", form())).status, 409);
  assert.deepEqual(calls, ["upload", "posts/new"]);
});

function auth(route, body) {
  return prod("/auth/" + route, "POST", JSON.stringify(body), {
    "Content-Type": "application/json",
  });
}
const credentials = {
  email: "  Example@Example.com ",
  password: "  correct password  ",
};
const signup = { ...credentials, name: " Test User " };

test("signup stores an Argon2id hash, preserves spaces and returns only the profile", async (t) => {
  t.mock.method(User, "exists", async () => null);
  t.mock.method(User, "create", async (fields) => new User(fields));
  const res = await auth("signup", signup);
  assert.equal(res.status, 201);
  const saved = User.create.mock.calls[0].arguments[0];
  assert.match(saved.password, /^\$argon2id\$/);
  assert.ok(await argon2.verify(saved.password, credentials.password));
  assert.equal(saved.email, "example@example.com");
  assert.equal(saved.name, "Test User");
  assert.deepEqual(Object.keys(res.data.user).sort(), ["_id", "email", "name"]);
  assert.doesNotMatch(JSON.stringify(res.data), /password|argon2/);
});
test("signup handles both existing addresses and duplicate key races", async (t) => {
  t.mock.method(User, "exists", async () => true);
  assert.equal((await auth("signup", signup)).status, 409);
  User.exists.mock.mockImplementation(async () => null);
  t.mock.method(User, "create", async () => {
    throw Object.assign(new Error(), { code: 11000 });
  });
  assert.equal((await auth("signup", signup)).status, 409);
});
test("invalid signup fails validation without leaking password", async () => {
  const res = await auth("signup", {
    name: "a",
    email: "bad",
    password: "short",
  });
  assert.equal(res.status, 422);
  assert.doesNotMatch(JSON.stringify(res.data), /short/);
});

test("login returns a signed one-hour token and /me checks the current user", async (t) => {
  const password = await argon2.hash(credentials.password);
  t.mock.method(User, "findOne", ({ email }) => ({
    select: async () => (email === user.email ? { ...user, password } : null),
  }));
  const res = await auth("login", credentials);
  assert.equal(res.status, 200);
  const { token, expiresIn } = res.data;
  assert.equal(expiresIn, 3600);
  const payload = jwt.verify(token, process.env.JWT_SECRET, {
    algorithms: ["HS256"],
  });
  assert.equal(payload.sub, String(user._id));
  assert.equal(payload.exp - payload.iat, expiresIn);
  assert.deepEqual(Object.keys(payload).sort(), ["exp", "iat", "sub"]);
  const me = await prod("/auth/me", "GET", undefined, {
    Authorization: "Bearer " + token,
  });
  assert.equal(me.status, 200);
  assert.deepEqual(me.data.user, res.data.user);
  assert.doesNotMatch(JSON.stringify([me.data, res.data]), /password|argon2/);
});
test("unknown email and wrong password have the same response", async (t) => {
  const password = await argon2.hash("different password");
  t.mock.method(User, "findOne", () => ({
    select: async () => ({ ...user, password }),
  }));
  const wrong = await auth("login", credentials);
  User.findOne.mock.mockImplementation(() => ({ select: async () => null }));
  const missing = await auth("login", credentials);
  assert.equal(wrong.status, 401);
  assert.equal(missing.status, 401);
  assert.deepEqual(wrong.data, missing.data);
});
test("reject missing, malformed, expired, incorrectly signed and unsupported JWTs", async () => {
  const sub = String(user._id);
  for (const header of [
    "",
    "Basic invalid",
    "Bearer invalid",
    "Bearer " + jwt.sign({ sub }, process.env.JWT_SECRET, { expiresIn: -1 }),
    "Bearer " + jwt.sign({ sub }, randomBytes(32), { expiresIn: 60 }),
    "Bearer " +
      jwt.sign({ sub }, process.env.JWT_SECRET, {
        algorithm: "HS384",
        expiresIn: 60,
      }),
    "Bearer " + jwt.sign({ sub }, process.env.JWT_SECRET),
  ]) {
    assert.equal(
      (await prod("/auth/me", "GET", undefined, { Authorization: header }))
        .status,
      401,
    );
  }
  User.findById.mock.mockImplementation(async () => null);
  assert.equal(
    (await prod("/auth/me", "GET", undefined, authorization)).status,
    401,
  );
});

test("Mongoose populates only referenced users on a mixed page", async (t) => {
  Post.populate.mock.restore();
  t.mock.method(Post, "countDocuments", async () => 2);
  t.mock.method(Post.collection, "find", () => ({
    toArray: async () => [
      { ...post },
      { creator: { name: "Legacy", email: "hidden@example.org" } },
    ],
  }));
  t.mock.method(User.collection, "find", (query, options) => {
    assert.deepEqual(Object.keys(options.projection).sort(), ["_id", "name"]);
    assert.equal(query._id.$in.length, 1);
    assert.ok(user._id.equals(query._id.$in[0]));
    return { toArray: async () => [{ _id: user._id, name: user.name }] };
  });
  const res = await prod("/feed/posts");
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.data.posts.map((p) => p.creator),
    [{ _id: String(user._id), name: user.name }, { name: "Legacy" }],
  );
});

test("login and signup have independent IP limits", async () => {
  const limits = require("./middleware/limits");
  for (const [route, count] of [
    ["signup", 5],
    ["login", 15],
  ]) {
    await limits[route].resetKey("127.0.0.1");
    for (let i = 0; i < count; i++)
      assert.equal((await auth(route, {})).status, 422);
    assert.equal((await auth(route, {})).status, 429);
    await limits[route].resetKey("127.0.0.1");
  }
});
test("owner update quota runs before file parsing", async () => {
  for (let i = 0; i < 30; i++)
    assert.equal(
      (await prod(path, "PUT", form(png, "text/plain"))).status,
      422,
    );
  assert.equal((await prod(path, "PUT", form())).status, 429);
  assert.deepEqual(calls, []);
});
