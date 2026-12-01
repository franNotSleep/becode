import assert from "node:assert/strict";
import { previewUrl } from "./preview-url.ts";

const base = "http://localhost:3000";
assert.equal(previewUrl(base, ""), "http://localhost:3000/");
assert.equal(previewUrl(base, "/events/1?x=2#y"), "http://localhost:3000/events/1?x=2#y");
assert.equal(previewUrl(base, "events"), "http://localhost:3000/events");
assert.equal(previewUrl(base, "http://localhost:3000/a"), "http://localhost:3000/a");
assert.equal(previewUrl(base, "https://evil.com"), null);
assert.equal(previewUrl(base, "//evil.com"), null);
assert.equal(previewUrl(base, "/\\evil.com"), null);
assert.equal(previewUrl(base, "javascript:alert(1)"), null);
assert.equal(previewUrl(base, "http://localhost:3002/"), null);
console.log("preview-url: ok");
