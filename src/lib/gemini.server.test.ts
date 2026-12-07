import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeImageStructured, streamChat } from "./gemini.server";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Gemini server client", () => {
  it("sends image analysis through Gemini structured output", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"meal_name":"Sopa"}' }] } }],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      analyzeImageStructured({
        system: "System prompt",
        prompt: "Describe this meal",
        imageDataUrl: "data:image/jpeg;base64,Zm9v",
        schema: { type: "object", properties: { meal_name: { type: "string" } } },
      }),
    ).resolves.toEqual({ meal_name: "Sopa" });

    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(":generateContent");
    expect(new Headers(request.headers).get("x-goog-api-key")).toBe("test-gemini-key");
    expect(url).not.toContain("test-gemini-key");
    expect(JSON.parse(request.body as string)).toMatchObject({
      generationConfig: { responseMimeType: "application/json" },
      contents: [
        {
          parts: [
            { inlineData: { mimeType: "image/jpeg", data: "Zm9v" } },
            { text: "Describe this meal" },
          ],
        },
      ],
    });
  });

  it("maps assistant messages and yields streamed Gemini text", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(
          [
            'data: {"candidates":[{"content":{"parts":[{"text":"Olá"}]}}]}',
            'data: {"candidates":[{"content":{"parts":[{"text":"!"}]}}]}',
          ].join("\n\n"),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const chunks: string[] = [];
    for await (const chunk of streamChat({
      system: "System prompt",
      messages: [
        { role: "user", content: "Olá" },
        { role: "assistant", content: "Olá!" },
      ],
    })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(["Olá", "!"]);
    const [url, request] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain(":streamGenerateContent?alt=sse");
    expect(JSON.parse(request.body as string).contents).toEqual([
      { role: "user", parts: [{ text: "Olá" }] },
      { role: "model", parts: [{ text: "Olá!" }] },
    ]);
  });

  it("retries a temporary Gemini 503 before yielding stream content", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('data: {"error":{"code":503,"message":"Temporarily overloaded"}}', {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response('data: {"candidates":[{"content":{"parts":[{"text":"Olá"}]}}]}', {
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const chunks: string[] = [];
    for await (const chunk of streamChat({
      system: "System prompt",
      messages: [{ role: "user", content: "Olá" }],
    })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(["Olá"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("retries Gemini 429 responses before yielding stream content", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test-gemini-key");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('data: {"error":{"code":429,"message":"Temporarily rate limited"}}', {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response('data: {"candidates":[{"content":{"parts":[{"text":"Olá"}]}}]}', {
          status: 200,
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const chunks: string[] = [];
    for await (const chunk of streamChat({
      system: "System prompt",
      messages: [{ role: "user", content: "Olá" }],
    })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(["Olá"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
