import { decodeMermaidEntities, repairMermaidSource } from "./mermaid-source";

type MermaidRenderResult = { svg: string; bindFunctions?: (element: Element) => void };
type MermaidModule = {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<MermaidRenderResult>;
};
export type MermaidTheme = "light" | "dark";

let modulePromise: Promise<MermaidModule> | null = null;
let queue: Promise<unknown> = Promise.resolve();
let sequence = 0;

function loadMermaid(): Promise<MermaidModule> {
  modulePromise ??= import("mermaid").then(
    (module) => (module.default ?? module) as MermaidModule,
    (error) => {
      modulePromise = null;
      throw error;
    }
  );
  return modulePromise;
}

/**
 * Mermaid keeps one global configuration, so each drawing sets it and finishes before the next starts.
 *
 * Labels are SVG text, never HTML: Mermaid sizes HTML labels with getBoundingClientRect, which the
 * page zoom (`--desktop-ui-density` on the body) shrinks, so the boxes came out too small and cut the text off.
 */
export function renderMermaid(code: string, theme: MermaidTheme): Promise<MermaidRenderResult> {
  const run = async () => {
    const mermaid = await loadMermaid();
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: theme === "dark" ? "dark" : "neutral",
      suppressErrorRendering: true,
      htmlLabels: false,
      // Mermaid places a mind map's round root for centred text but leaves SVG text left-aligned.
      themeCSS: '.mindmap-node .label[transform^="translate(0,"] text { text-anchor: middle; }',
      // A diagram's own init block may set colours, not bring HTML labels back.
      secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges", "htmlLabels"]
    });
    const render = async (source: string) => {
      const result = await mermaid.render(`markdown-mermaid-${++sequence}`, source);
      return { ...result, svg: decodeMermaidEntities(result.svg) };
    };
    try {
      return await render(code);
    } catch (error) {
      const repaired = repairMermaidSource(code);
      if (repaired === code) throw error;
      return await render(repaired);
    }
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

export function mermaidSvgSize(svg: string): { width: number; height: number } {
  const box = /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(svg);
  return { width: Number(box?.[1]) || 800, height: Number(box?.[2]) || 600 };
}

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Saves the diagram as a PNG on white; as an SVG when the browser cannot turn it into a picture. */
export async function downloadMermaidImage(code: string, baseName = "diagram"): Promise<void> {
  const { svg } = await renderMermaid(code, "light");
  const { width, height } = mermaidSvgSize(svg);
  const element = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  element.setAttribute("width", String(width));
  element.setAttribute("height", String(height));
  const source = new XMLSerializer().serializeToString(element);
  const svgBlob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
  try {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
    await image.decode();
    const scale = Math.max(0.1, Math.min(2, 8000 / Math.max(width, height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas unavailable");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("png unavailable");
    saveBlob(png, `${baseName}.png`);
  } catch {
    saveBlob(svgBlob, `${baseName}.svg`);
  }
}
