import { test } from "node:test";
import assert from "node:assert/strict";
import { publicCase } from "../server/showcase.ts";

test("original scenes use a fresh anonymous page cookie and an empty same-origin POST", async () => {
  const portal = "https://developer.realsee.ai";
  for (const [slug, operation] of [
    ["new-space-original", "work"], ["new-space", "work"],
    ["factory-equipment", "work"], ["spray-booth-layout", "work"],
    ["park-facilities", "tour"], ["hospitality-vr", "tour"],
    ["hospitality-vr", "features"], ["hospitality-vr", "cover"],
  ]) {
    const calls: string[] = [];
    const transport: typeof fetch = async (input, init) => {
      calls.push(String(input));
      assert.equal(init?.redirect, "error");
      if (calls.length === 1) {
        assert.equal(init?.headers, undefined);
        return new Response("", { headers: { "set-cookie": "csrf=sample; Path=/" } });
      }
      assert.equal(init?.method, "POST");
      assert.equal(init.body, undefined);
      assert.deepEqual(init.headers, {
        origin: portal, referer: portal + "/showcase/" + slug,
        cookie: "csrf=sample", "x-csrf-token": "sample",
      });
      return Response.json({slug});
    };
    assert.deepEqual(await publicCase(slug, operation, transport), {slug});
    assert.deepEqual(calls, [portal + "/showcase/" + slug, portal + "/api/showcase/" + slug + "/" + operation]);
  }
});
