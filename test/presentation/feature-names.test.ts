import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import english from "../../texts/en-US.json";
import { FEATURE_TEXTS, featureLabel } from "../../src/presentation/feature-names";

const t = (key: string) => (english as Record<string, string>)[key] ?? key;

describe("the features in the usage", () => {
  it("name the assistant's packs by the assistant, outside the list of features always shown", () => {
    expect(featureLabel(t, "setup_pack")).toBe("Setup wizard");
    expect(Object.keys(FEATURE_TEXTS)).not.toContain("setup_pack");
  });

  it("name a listed feature by its text, and an unknown one by its id", () => {
    expect(featureLabel(t, "search")).toBe(t("settings_statistics_feature_search"));
    expect(featureLabel(t, "from_a_plugin")).toBe("from_a_plugin");
  });
});

describe("the shelf join in the usage", () => {
  it("is named in every language of the catalog", () => {
    const key = "settings_statistics_feature_shelf_compose";
    const dir = join(__dirname, "../../texts");
    expect(FEATURE_TEXTS.shelf_compose).toBe(key);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      const catalog = JSON.parse(readFileSync(join(dir, file), "utf8")) as Record<string, string>;
      expect(catalog[key], file).toBeTruthy();
    }
  });
});
