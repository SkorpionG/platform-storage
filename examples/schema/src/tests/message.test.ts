import { describe, expect, it } from "vitest";

import { messageOf } from "../message";

describe("messageOf", () => {
  it("answers with an error's own message", () => {
    expect(messageOf(new Error("the device refused"))).toBe("the device refused");
  });

  it("answers with anything else as text, since a backend can reject with a string", () => {
    expect(messageOf("quota")).toBe("quota");
  });
});
