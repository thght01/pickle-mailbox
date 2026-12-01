// CSS is not loaded as text in the Workers test pool, so the stylesheet itself is checked by the rendered
// light/dark screenshot; here only the JS hook that the stylesheet depends on is pinned.
import { expect, it } from "vitest";
import app from "../public/js/app.js?raw";

it("message rows carry the sender kind that the bubble colour rules select on", () => {
  expect(app).toContain("dataset: { messageId: String(m.id), kind: kMeta.id }");
});
