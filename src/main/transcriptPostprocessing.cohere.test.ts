import { describe, expect, it } from "vitest";
import { normalizeTranscript } from "./transcriptPostprocessing";

const nano = (text: string, dictionary: string[] = []) =>
  normalizeTranscript(text, "cohere", dictionary);

describe("Cohere Nano post-processing", () => {
  it("writes spoken pull request numbers as references", () => {
    expect(nano("Regarding merging PR four fifty two, is it safe?")).toBe(
      "Regarding merging PR #452, is it safe?",
    );
    expect(nano("P. R. Four Fifty One.")).toBe("PR #451.");
  });

  it("writes spoken quantities, prices and times as digits", () => {
    expect(
      nano("Because thirty minutes isn't typed as numbers, neither is $200 or five thirty p.m."),
    ).toBe("Because 30 minutes isn't typed as numbers, neither is $200 or 5:30 PM.");
    expect(nano("It costs two hundred dollars, about one percent.")).toBe(
      "It costs $200, about 1%.",
    );
  });

  it("writes both ends of a range the same way", () => {
    expect(nano("It takes five to ten minutes.")).toBe("It takes 5 to 10 minutes.");
    expect(nano("It's probably like three or four days.")).toBe(
      "It's probably like 3 or 4 days.",
    );
    expect(nano("Open five to ten p.m. daily.")).toBe("Open 5 to 10 PM daily.");
    expect(nano("Pick one or two.")).toBe("Pick one or two.");
  });

  it("drops the last dot of p.m. only inside a sentence", () => {
    expect(nano("Call me by 5 p.m. tomorrow.")).toBe("Call me by 5 PM tomorrow.");
    expect(nano("It starts at 5:30 p.m. IST, or 6 p.m., I think.")).toBe(
      "It starts at 5:30 PM IST, or 6 PM, I think.",
    );
    expect(nano("We met at 5 p.m. Then we left.")).toBe("We met at 5 PM. Then we left.");
  });

  it("leaves ordinary words alone", () => {
    for (const text of [
      "The PR one of us opened.",
      "One day I will.",
      "I remember this one time.",
      "Wait one minute.",
      "It has the one time upload link.",
      "A one on one meeting.",
    ]) expect(nano(text)).toBe(text);
  });

  it("keeps you know and I mean but drops hesitations and stutters", () => {
    expect(nano("Um, I I think, you know, it's, uh, basically done. I mean, yeah.")).toBe(
      "I think, you know, it's, basically done. I mean, yeah.",
    );
  });

  it("returns nothing for a transcript without words", () => {
    expect(nano("...")).toBe("");
  });

  it("only rewrites numbers in English", () => {
    expect(
      normalizeTranscript("Il y a six cents personnes.", "cohere", [], undefined, undefined, "fr"),
    ).toBe("Il y a six cents personnes.");
  });

  it("applies saved words", () => {
    expect(nano("I'm using Coinex.", ["KoinX"])).toBe("I'm using KoinX.");
  });
});
