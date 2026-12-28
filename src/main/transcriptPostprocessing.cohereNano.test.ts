import { describe, expect, it } from "vitest";
import { normalizeTranscript } from "./transcriptPostprocessing";

const nano = (text: string, dictionary: string[] = []) =>
  normalizeTranscript(text, "cohere-nano", dictionary);

describe("Cohere Nano post-processing", () => {
  it("writes spoken pull request numbers as references", () => {
    expect(nano("Regarding merging PR four fifty two, is it safe?")).toBe(
      "Regarding merging PR #452, is it safe?",
    );
    expect(nano("P. R. Four Fifty One.")).toBe("PR #451.");
  });

  it("leaves other numbers as the model wrote them", () => {
    expect(nano("It's probably like three or four days.")).toBe(
      "It's probably like three or four days.",
    );
    expect(nano("The PR one of us opened.")).toBe("The PR one of us opened.");
  });

  it("applies saved words", () => {
    expect(nano("I'm using Coinex.", ["KoinX"])).toBe("I'm using KoinX.");
  });
});
