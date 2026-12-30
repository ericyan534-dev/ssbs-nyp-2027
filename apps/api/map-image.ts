import { SaxesParser } from "saxes";
import { fail } from "./db.ts";

// Campus map uploads accept vector geometry and text only. Incoming XML is never served.
const elements = new Set([
  "svg",
  "g",
  "defs",
  "title",
  "desc",
  "path",
  "line",
  "polyline",
  "polygon",
  "rect",
  "circle",
  "ellipse",
  "text",
  "tspan",
  "clipPath",
  "linearGradient",
  "radialGradient",
  "stop",
]);
const attributes = new Set([
  "xmlns",
  "id",
  "viewBox",
  "width",
  "height",
  "x",
  "y",
  "x1",
  "x2",
  "y1",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "fx",
  "fy",
  "d",
  "points",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "opacity",
  "transform",
  "clip-path",
  "clip-rule",
  "gradientTransform",
  "gradientUnits",
  "offset",
  "stop-color",
  "stop-opacity",
  "font-size",
  "font-family",
  "font-weight",
  "text-anchor",
  "dominant-baseline",
  "preserveAspectRatio",
  "version",
]);
export function validateMapSvg(input: Buffer) {
  const parser = new SaxesParser({ xmlns: false });
  let nodes = 0;
  const reject = () => fail(400, "SVG 地图仅支持静态图形、路径和文字");
  parser.on("error", reject);
  parser.on("doctype", reject);
  parser.on("processinginstruction", reject);
  parser.on("opentag", (tag) => {
    nodes++;
    if (
      (nodes === 1 && tag.name !== "svg") ||
      nodes > 50000 ||
      !elements.has(tag.name)
    )
      reject();
    for (const [name, value] of Object.entries(tag.attributes)) {
      if (!attributes.has(name)) reject();
      if (name === "xmlns") {
        if (value !== "http://www.w3.org/2000/svg") reject();
        continue;
      }
      if (/[<>&\\:"'\u0000-\u0008]/.test(value)) reject();
      if (/url\s*\(/i.test(value) && !/^url\(#[\w.-]+\)$/.test(value)) reject();
    }
  });
  try {
    parser.write(input.toString("utf8")).close();
  } catch {
    reject();
  }
  if (!nodes) reject();
}
