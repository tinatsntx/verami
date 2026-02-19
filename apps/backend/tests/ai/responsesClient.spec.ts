import { describe, expect, it } from "vitest";

import { extractFunctionToolCalls, getResponseOutputText, parseResponseJson } from "../../src/ai/responsesClient";

describe("responsesClient helpers", () => {
  it("extracts output text from message content when output_text is empty", () => {
    const response = {
      output_text: "",
      output: [
        {
          type: "message",
          content: [
            { type: "output_text", text: "First line." },
            { type: "output_text", text: "Second line." },
          ],
        },
      ],
    };

    expect(getResponseOutputText(response)).toBe("First line.\nSecond line.");
  });

  it("parses json output payloads", () => {
    const response = {
      output_text: "{\"ok\":true,\"count\":3}",
      output: [],
    };

    expect(parseResponseJson<{ ok: boolean; count: number }>(response)).toEqual({
      ok: true,
      count: 3,
    });
  });

  it("extracts function tool calls and parsed arguments", () => {
    const response = {
      output: [
        {
          type: "function_call",
          name: "lookup_profile",
          arguments: "{\"userId\":\"abc123\",\"includeHistory\":true}",
        },
      ],
    };

    expect(extractFunctionToolCalls(response)).toEqual([
      {
        name: "lookup_profile",
        arguments: {
          userId: "abc123",
          includeHistory: true,
        },
      },
    ]);
  });
});
