import enUs from "../languages/en-us.json";
import th from "../languages/th.json";

// English is the source dictionary: its keys type every lookup, and it fills any gap in a translation.
export type MessageKey = keyof typeof enUs;
export type Messages = Partial<Record<MessageKey, string>>;
export type MessageValues = Record<string, string | number>;

export const LANGUAGES = {
  "en-us": { name: "English", lang: "en", messages: enUs as Messages },
  th: { name: "ไทย", lang: "th", messages: th as Messages },
} as const;

export type Language = keyof typeof LANGUAGES;

const english: Record<MessageKey, string> = enUs;
const PLACEHOLDER = /\{(\w+)\}/g;

export function translate(messages: Messages, key: MessageKey, values: MessageValues = {}): string {
  const text = messages[key] || english[key];
  return text.replace(PLACEHOLDER, (match, name: string) => Object.hasOwn(values, name) ? String(values[name]) : match);
}

/** Message bases with `.one` and `.other` forms, such as `copier.apply`. */
export type CountKey = MessageKey extends infer K ? K extends `${infer Base}.other` ? Base : never : never;

/** Picks the plural form for the language, then fills `{count}` and any other values. */
export function translateCount(language: Language, key: CountKey, count: number, values: MessageValues = {}): string {
  const form = new Intl.PluralRules(LANGUAGES[language].lang).select(count);
  const formKey = `${key}.${form}`;
  const chosen = (Object.hasOwn(english, formKey) ? formKey : `${key}.other`) as MessageKey;
  return translate(LANGUAGES[language].messages, chosen, { ...values, count });
}

export function placeholdersOf(text: string): string[] {
  return [...new Set(Array.from(text.matchAll(PLACEHOLDER), ([, name]) => name!))].sort();
}

/** Lists what a translator needs to fix before a dictionary matches English. */
export function dictionaryProblems(messages: Record<string, string>): string[] {
  const problems: string[] = [];
  for (const key of Object.keys(english) as MessageKey[]) {
    if (!Object.hasOwn(messages, key)) {
      problems.push(`Missing ${key}`);
      continue;
    }
    const expected = placeholdersOf(english[key]);
    const found = placeholdersOf(messages[key]!);
    if (expected.join() !== found.join()) {
      const list = (names: string[]) => names.map((name) => `{${name}}`).join(", ") || "none";
      problems.push(`Placeholders differ in ${key}: expected ${list(expected)}, found ${list(found)}`);
    }
  }
  for (const key of Object.keys(messages)) {
    if (!Object.hasOwn(english, key)) problems.push(`Unknown key ${key}`);
  }
  return problems;
}

export function parseLanguage(stored: string | null): Language {
  return stored !== null && Object.hasOwn(LANGUAGES, stored) ? stored as Language : "en-us";
}
