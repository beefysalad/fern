import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HeroDownload } from "./hero-download";

describe("HeroDownload", () => {
  const html = renderToStaticMarkup(<HeroDownload />);

  it("is a real link to the download page, so it works without JavaScript", () => {
    expect(html).toMatch(/<a [^>]*href="\/download"/);
  });

  it("says what it is and shows both platform logos", () => {
    expect(html).toContain("Download the desktop app");
    expect(html.match(/<svg/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
