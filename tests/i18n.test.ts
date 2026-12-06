import { describe, expect, it } from "vitest";
import { dictionaryProblems, LANGUAGES, parseLanguage, placeholdersOf, translate, translateCount } from "../src/app/i18n";

const english = LANGUAGES["en-us"].messages;
const thai = LANGUAGES.th.messages;

describe("translate", () => {
  it("fills named placeholders wherever the translation puts them", () => {
    expect(translate(english, "detection.sampleDelay.warning", { delay: "10.00" })).toBe("Seems delayed by 10.00 ms");
    expect(translate(thai, "detection.sampleDelay.warning", { delay: "10.00" })).toBe("เสียงนี้อาจดีเลย์ 10.00 มิลลิวินาที");
  });

  it("formats each countdown step of the confirmation button", () => {
    expect([3, 2, 1].map((seconds) => translate(english, "detection.sampleDelay.countdown", { seconds })))
      .toEqual(["Resolve the delay file(s) (3s)", "Resolve the delay file(s) (2s)", "Resolve the delay file(s) (1s)"]);
    expect(translate(thai, "detection.sampleDelay.countdown", { seconds: 3 })).toBe("แก้ดีเลย์ของไฟล์เสียง (3 วินาที)");
  });

  it("falls back to English for a missing or empty translation", () => {
    expect(translate({}, "common.cancel")).toBe("Cancel");
    expect(translate({ "common.cancel": "" }, "common.cancel")).toBe("Cancel");
  });

  it("leaves a placeholder visible when its value is missing", () => {
    expect(translate(english, "detection.sampleDelay.countdown")).toBe("Resolve the delay file(s) ({seconds}s)");
  });
});

describe("translateCount", () => {
  it("picks the English singular or plural and fills the count", () => {
    expect(translateCount("en-us", "copier.apply", 1)).toBe("Copy hitsounds to 1 difficulty");
    expect(translateCount("en-us", "copier.apply", 3)).toBe("Copy hitsounds to 3 difficulties");
  });

  it("uses Thai's single form for every count", () => {
    expect(translateCount("th", "copier.apply", 1)).toBe(translateCount("th", "copier.apply", 3).replace("3", "1"));
  });
});

describe("dictionaries", () => {
  it("finds each placeholder name once", () => {
    expect(placeholdersOf("{seconds} of {delay}, {seconds} again")).toEqual(["delay", "seconds"]);
    expect(placeholdersOf("No placeholders")).toEqual([]);
  });

  it("keep Thai keys and placeholders in step with English", () => {
    expect(dictionaryProblems(thai)).toEqual([]);
  });

  it("reports missing keys, unknown keys and changed placeholders", () => {
    const { "common.cancel": _, ...withoutCancel } = english;
    const broken = { ...withoutCancel, "detection.sampleDelay.warning": "Delay {ms}", "detection.extra": "Extra" };
    expect(dictionaryProblems(broken)).toEqual([
      "Missing common.cancel",
      "Placeholders differ in detection.sampleDelay.warning: expected {delay}, found {ms}",
      "Unknown key detection.extra",
    ]);
  });
});

describe("parseLanguage", () => {
  it("restores a saved language and starts in English otherwise", () => {
    expect(parseLanguage("th")).toBe("th");
    expect(parseLanguage("en-us")).toBe("en-us");
    expect(parseLanguage(null)).toBe("en-us");
    expect(parseLanguage("fr")).toBe("en-us");
    expect(parseLanguage("toString")).toBe("en-us");
  });
});
