import cn from "./cn";
import { merge } from "../utils/merge";
import { safeLocalStorage } from "@/app/utils";

import type { LocaleType } from "./cn";
export type { LocaleType, PartialLocaleType } from "./cn";

const localStorage = safeLocalStorage();

// 仅保留简体中文
const ALL_LANGS = {
  cn,
};

export type Lang = keyof typeof ALL_LANGS;

export const AllLangs = Object.keys(ALL_LANGS) as Lang[];

export const ALL_LANG_OPTIONS: Record<Lang, string> = {
  cn: "简体中文",
};

const LANG_KEY = "lang";
const DEFAULT_LANG: Lang = "cn";

const fallbackLang = cn;
const targetLang = ALL_LANGS[getLang()] as LocaleType;

// if target lang missing some fields, it will use fallback lang string
merge(fallbackLang, targetLang);

export default fallbackLang as LocaleType;

function getItem(key: string) {
  return localStorage.getItem(key);
}

function setItem(key: string, value: string) {
  localStorage.setItem(key, value);
}

export function getLang(): Lang {
  const savedLang = getItem(LANG_KEY);
  if (savedLang && AllLangs.includes(savedLang as Lang)) {
    return savedLang as Lang;
  }
  return DEFAULT_LANG;
}

export function changeLang(lang: Lang) {
  setItem(LANG_KEY, lang);
  location.reload();
}

export function getISOLang() {
  return "zh-CN";
}

export function getSTTLang(): string {
  return "zh-CN";
}
