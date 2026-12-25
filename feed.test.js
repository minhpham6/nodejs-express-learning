const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { Writable } = require("node:stream");

delete process.env.CLOUDINARY_URL;
delete process.env.MONGODB_URI;
const mongoose = require("mongoose");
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
  return async (route, method = "GET", body, headers = {}) => {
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
  post = { ...old, save: async () => calls.push("save") };
  t.mock.method(Post, "findById", async () => post);
  t.mock.method(Post, "findByIdAndDelete", async () => {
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

test("production rejects writes before parsing JSON or multipart without Cloudinary", async () => {
  delete process.env.CLOUDINARY_URL;
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const res = await prod(
      method === "POST" ? "/feed/post" : path,
      method,
      form(png, "text/plain"),
    );
    assert.equal(res.status, 403);
  }
  assert.equal(
    (await prod(path, "PUT", "{", { "Content-Type": "application/json" }))
      .status,
    403,
  );
  assert.deepEqual(calls, []);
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
      return [old];
    },
  }));
  for (const client of [dev, prod]) {
    const { data } = await client("/feed/posts?page=2");
    assert.equal(data.totalItems, 5);
    assert.equal(data.totalPages, 3);
    assert.deepEqual(data.posts, [old]);
    assert.equal(data.canEdit, client === dev);
    assert.deepEqual((await client(path)).data.post, old);
  }
  assert.equal((await dev("/feed/posts?page=0")).status, 400);
});
test("invalid and missing posts", async () => {
  assert.equal((await dev("/feed/post/bad")).status, 400);
  post = null;
  assert.equal((await dev(path)).status, 404);
  assert.equal((await dev(path, "PUT", form())).status, 404);
  assert.equal((await dev(path, "DELETE")).status, 404);
  assert.deepEqual(calls, ["delete"]);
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
  post.save = fail;
  assert.equal((await dev(path, "PUT", form())).status, 500);
  assert.deepEqual(calls, ["upload", "posts/new"]);
});
test("delete skips default, external and legacy images", async () => {
  for (post of [
    { imageUrl: "images/screenshot.png" },
    { ...old, imageUrl: "https://example.org/photo.jpg" },
    { imageUrl: old.imageUrl },
  ]) {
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
  Post.findByIdAndDelete.mock.mockImplementation(fail);
  assert.equal((await dev(path, "DELETE")).status, 500);
  assert.deepEqual(calls, []);
});
test("missing Cloudinary configuration prevents uploads", async () => {
  delete process.env.CLOUDINARY_URL;
  assert.equal((await dev("/feed/post", "POST", form())).status, 503);
  assert.deepEqual(calls, []);
});
