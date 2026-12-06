/**
 * Words the design checks use to recognise what a card is about, per
 * language. The checks only give hints, so a missing word means a missed
 * hint, never a wrong card. Add a language by adding a column here; the
 * validator the model runs is rebuilt with `npm run build:a2ui-skill`.
 *
 * zh: Chinese · en: English · id: Indonesian (the portal's largest market)
 */
type Lexicon = Record<"zh" | "en" | "id", string[]>;

/** A step that is something to check rather than something to do. */
export const CHECK_WORDS: Lexicon = {
  zh: ["检查", "确认", "核对", "验证", "排查"],
  en: ["check", "verify", "confirm", "ensure", "make sure"],
  id: ["periksa", "cek", "pastikan", "verifikasi", "konfirmasi"]
};

/** A first table column naming options being compared. */
export const OPTION_WORDS: Lexicon = {
  zh: ["方案", "选项", "型号", "产品", "机型", "套餐", "版本"],
  en: ["option", "model", "plan", "product", "tier", "edition"],
  id: ["opsi", "pilihan", "model", "produk", "paket", "versi"]
};

/** A request to compute something. */
export const CALCULATE_WORDS: Lexicon = {
  zh: ["计算", "估算", "算一下", "测算"],
  en: ["calculate", "compute", "estimate"],
  id: ["hitung", "menghitung", "estimasi", "perkiraan"]
};

/** Units that make a number a figure worth showing as a Metric. */
export const UNIT_WORDS: Lexicon = {
  zh: ["平方米", "平", "米", "台", "个", "次", "天", "小时", "分钟", "秒", "元", "万元", "亿", "核"],
  en: ["%", "dBm", "dBi", "dB", "MHz", "GHz", "kHz", "Mbps", "Gbps", "kbps", "ms", "km", "m²", "㎡", "kW", "W", "V", "A", "GB", "TB", "kg", "℃", "m"],
  id: ["hari", "jam", "menit", "detik", "unit", "buah"]
};

/** Currency signs written before the number. */
export const CURRENCY_PREFIXES = ["Rp", "US$", "$", "¥", "€", "RM", "S$"];

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Words of every language as one case-insensitive pattern; Latin words match whole words only. */
export function lexiconPattern(lexicon: Lexicon): RegExp {
  const words = [...new Set(Object.values(lexicon).flat())].sort((a, b) => b.length - a.length);
  return new RegExp(words.map((word) => (/^[a-z ]+$/i.test(word) ? `\\b${escape(word)}\\b` : escape(word))).join("|"), "i");
}

/** A number with a currency sign before it or a unit after it. */
export function numberWithUnitPattern(): RegExp {
  const units = [...new Set(Object.values(UNIT_WORDS).flat())].sort((a, b) => b.length - a.length);
  const unit = units.map((word) => (/^[a-z]+$/i.test(word) ? `${escape(word)}\\b` : escape(word))).join("|");
  const prefix = [...CURRENCY_PREFIXES].sort((a, b) => b.length - a.length).map(escape).join("|");
  const number = "[-+]?\\d+(?:[.,]\\d+)*";
  return new RegExp(`(?:${prefix})\\s?${number}|${number}\\s*(?:${unit})`, "gi");
}

/**
 * How much room a string takes, counting a CJK character as two Latin ones,
 * so length limits mean the same in Chinese, English and Indonesian.
 */
export function displayWidth(value: string): number {
  const wide = (value.match(/[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/g) ?? []).length;
  return value.length + wide;
}
