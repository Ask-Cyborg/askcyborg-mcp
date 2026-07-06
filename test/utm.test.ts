/**
 * UTM attribution tests — every user-clickable askcyborg.com link the MCP
 * server emits must carry utm_source=mcp so MCP-driven traffic is measurable,
 * while machine-fetched corpus URLs must stay bare (the JSON files are
 * fetched by the worker itself; tagging them would pollute nothing but is
 * useless and could bust CDN caching).
 *
 * Runs under `bun test` (CI installs bun already; no extra deps).
 */
import { describe, expect, test, afterEach } from "bun:test";
import {
  previewUrl,
  loadPreviewCorpus,
  MCP_UTM_QUERY,
  _resetPreviewCorpusCache,
} from "../src/lib/askcyborg.js";
import { askCyborgConfig } from "../src/lib/config.js";
import { runSearchCompanies } from "../src/tools/search.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  askCyborgConfig.apiBase = "https://askcyborg.com";
  _resetPreviewCorpusCache();
});

describe("previewUrl", () => {
  test("appends UTM params to the preview link", () => {
    expect(previewUrl("openai")).toBe(
      "https://askcyborg.com/preview/openai?utm_source=mcp&utm_medium=ai_assistant",
    );
  });

  test("respects a configured apiBase override", () => {
    askCyborgConfig.apiBase = "https://staging.askcyborg.com";
    expect(previewUrl("stripe")).toBe(
      `https://staging.askcyborg.com/preview/stripe?${MCP_UTM_QUERY}`,
    );
  });

  test("produces a URL with exactly one query string", () => {
    const url = new URL(previewUrl("some-company"));
    expect(url.pathname).toBe("/preview/some-company");
    expect(url.searchParams.get("utm_source")).toBe("mcp");
    expect(url.searchParams.get("utm_medium")).toBe("ai_assistant");
    // No double-? or stray params.
    expect([...url.searchParams.keys()]).toEqual(["utm_source", "utm_medium"]);
  });
});

describe("machine-only URLs stay bare", () => {
  test("corpus JSON fetches carry no UTM params", async () => {
    const requested: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      requested.push(String(input));
      return new Response(JSON.stringify([]), {
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    _resetPreviewCorpusCache();
    askCyborgConfig.apiBase = "https://corpus-test.invalid";
    await loadPreviewCorpus();

    expect(requested.length).toBeGreaterThan(0);
    for (const url of requested) {
      expect(url).not.toContain("utm_");
    }
  });
});

describe("tool output", () => {
  test("search_companies preview links include utm_source=mcp", async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify([
          {
            company_key: "utm-probe-co",
            company_name: "UTM Probe Co",
            quick_data: {
              cyborgScore: { score: 7 },
              executiveSummary: { strategicProfile: "Tests attribution." },
            },
          },
        ]),
        { headers: { "Content-Type": "application/json" } },
      )) as typeof fetch;

    _resetPreviewCorpusCache();
    askCyborgConfig.apiBase = "https://tool-test.invalid";
    const result = await runSearchCompanies({ query: "UTM Probe" });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain(
      "/preview/utm-probe-co?utm_source=mcp&utm_medium=ai_assistant",
    );
  });
});
