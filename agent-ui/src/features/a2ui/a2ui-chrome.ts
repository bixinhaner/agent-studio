import { createContext, useContext } from "react";

/**
 * The few words a card draws itself (buttons, empty states, status names),
 * as opposed to the content the model wrote. They follow the card's own
 * language, so an English answer in a Chinese portal does not get Chinese
 * chrome and the other way round. Words that carry meaning for the answer —
 * a recommendation badge, a checklist title — are the model's to write; these
 * are only the fallbacks and controls.
 */
export type A2uiChromeLanguage = "zh" | "en";

const ZH = {
  loading: "界面加载中…",
  generating: "界面生成中…",
  renderFailed: "这部分内容没能显示成卡片，下面是它的文字内容。",
  renderFailedAdmin: "交互卡片无法显示",
  viewSource: "查看卡片源内容",
  readonlyAction: "记录视图中不会发送卡片操作",
  empty: "暂无数据",
  emptySteps: "暂无步骤",
  emptyChart: "暂无可绘制的数据",
  emptyCompare: "没有可对比的选项",
  other: "其他",
  total: "合计",
  showChart: "查看图表",
  showData: "查看数据",
  code: "代码",
  copy: "复制",
  copied: "已复制",
  copyTable: "复制表格",
  downloadCsv: "下载 CSV",
  recommended: "推荐",
  pro: "优点",
  con: "缺点",
  checklist: "检查清单",
  checklistProgress: "检查进度",
  critical: "关键",
  stepDone: "已完成",
  stepCurrent: "进行中",
  stepTodo: "待处理",
  stepWarning: "需注意",
  stepError: "失败",
  likelihoodHigh: "可能性高",
  likelihoodMedium: "可能性中",
  likelihoodLow: "可能性低",
  howToCheck: "怎么确认",
  howToFix: "怎么处理",
  zoomIn: "放大图片",
  zoomOut: "收起图片",
  imageFailed: "图片无法显示",
  imageInChat: "图片在对话中显示",
  figure: "图",
  video: "视频",
  audio: "音频",
  playVideo: "在新窗口播放视频",
  videoFailed: "视频无法播放",
  audioFailed: "音频无法播放",
  calculator: "计算器",
  liveCalc: "实时计算",
  reset: "恢复默认",
  formulaError: "公式有误",
  sweep: (output: string, input: string) => `${output} 随 ${input} 变化`,
  method: "计算方法与假设"
};

export type A2uiChrome = typeof ZH;

const EN: A2uiChrome = {
  loading: "Loading…",
  generating: "Building…",
  renderFailed: "This part couldn't be shown as a card. Here is its text.",
  renderFailedAdmin: "The card couldn't be displayed",
  viewSource: "Card source",
  readonlyAction: "Card actions are not sent from this view",
  empty: "No data",
  emptySteps: "No steps",
  emptyChart: "Nothing to plot",
  emptyCompare: "No options to compare",
  other: "Other",
  total: "Total",
  showChart: "Chart",
  showData: "Data",
  code: "Code",
  copy: "Copy",
  copied: "Copied",
  copyTable: "Copy table",
  downloadCsv: "Download CSV",
  recommended: "Recommended",
  pro: "Pro",
  con: "Con",
  checklist: "Checklist",
  checklistProgress: "Progress",
  critical: "Must pass",
  stepDone: "Done",
  stepCurrent: "In progress",
  stepTodo: "To do",
  stepWarning: "Attention",
  stepError: "Failed",
  likelihoodHigh: "Likely",
  likelihoodMedium: "Possible",
  likelihoodLow: "Unlikely",
  howToCheck: "How to check",
  howToFix: "How to fix",
  zoomIn: "Enlarge image",
  zoomOut: "Shrink image",
  imageFailed: "Image unavailable",
  imageInChat: "Image shown in the conversation",
  figure: "Figure",
  video: "Video",
  audio: "Audio",
  playVideo: "Play video in a new tab",
  videoFailed: "Video unavailable",
  audioFailed: "Audio unavailable",
  calculator: "Calculator",
  liveCalc: "Live",
  reset: "Reset",
  formulaError: "Formula error",
  sweep: (output: string, input: string) => `${output} vs ${input}`,
  method: "Method and assumptions"
};

export const A2UI_CHROME: Record<A2uiChromeLanguage, A2uiChrome> = { zh: ZH, en: EN };

/**
 * The language a card is written in, from the text inside its strings:
 * Chinese when Han characters make up a real share of the letters, otherwise
 * English (also the chrome for Indonesian, Burmese and other languages).
 */
export function a2uiCardLanguage(code: string): A2uiChromeLanguage {
  let han = 0;
  let latin = 0;
  for (const match of code.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    const value = match[1];
    // Ids, enum words, paths and URLs say nothing about the reader's language.
    if (/^(https?:\/\/|\/)\S*$/.test(value) || /^[\w.-]*$/.test(value)) continue;
    han += (value.match(/[㐀-鿿豈-﫿]/g) ?? []).length;
    latin += (value.match(/[A-Za-z]/g) ?? []).length;
  }
  // While a block streams its first string may be unfinished: go by any Han text.
  if (!han && !latin) return /[\u3400-\u9fff]/.test(code) ? "zh" : "en";
  // A Han character carries about as much text as three Latin letters.
  return han * 3 >= latin * 0.5 && han > 0 ? "zh" : "en";
}

export const A2uiChromeContext = createContext<A2uiChrome>(ZH);

export function useA2uiChrome(): A2uiChrome {
  return useContext(A2uiChromeContext);
}
