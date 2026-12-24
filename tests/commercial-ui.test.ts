import assert from "node:assert/strict";
import test from "node:test";
import { boundedJson } from "../src/lib/bounded-json";
import {
  messagePageOffset,
  selectConversation,
} from "../src/lib/conversations";

test("Conversation routes require an exact participant when the project has several threads", () => {
  const threads = [
    { id: "first", job_id: "project", applicant_id: "worker" },
    { id: "second", job_id: "project", applicant_id: "vendor" },
  ];
  assert.equal(
    selectConversation(threads, { job: "project", applicant: "vendor" })?.id,
    "second",
  );
  assert.equal(selectConversation(threads, { job: "project" }), undefined);
  assert.equal(
    selectConversation(threads, { job: "project", applicant: "absent" }),
    undefined,
  );
  assert.equal(
    selectConversation(threads, { id: "unrelated", job: "project" }),
    undefined,
  );
  assert.equal(selectConversation(threads, {}), threads[0]);
  assert.equal(messagePageOffset("2"), 100);
  for (const page of ["0", "-1", "1.5", "NaN", "1234567890"])
    assert.equal(messagePageOffset(page), 0);
});

test("Session JSON byte limit applies even without a Content-Length header", async () => {
  const request = (body: string, headers?: HeadersInit) =>
    new Request("http://localhost/api/session", {
      method: "POST",
      body,
      headers,
    });
  assert.deepEqual(await boundedJson(request('{"valid":true}'), 20), {
    valid: true,
  });
  assert.equal(await boundedJson(request('{"input":"long"}'), 12), null);
  assert.equal(await boundedJson(request('{"input":"éé"}'), 15), null);
  assert.equal(
    await boundedJson(request("true", { "content-length": "999" }), 20),
    null,
  );
  assert.equal(await boundedJson(request("{"), 20), null);
});
