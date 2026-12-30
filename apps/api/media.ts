import sharp from "sharp";
import { validateMapSvg } from "./map-image.ts";
import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fail, string } from "./db.ts";
export function mediaFiles(
  app: any,
  directory: string,
  authorize: (req: any) => Promise<any> | any,
  record: (asset: any, actor: any) => Promise<any> | any,
  list: () => Promise<any> | any,
  prefix: string,
  serve = true,
) {
  app.post(prefix, { bodyLimit: 9 * 1024 * 1024 }, async (req: any) => {
    const who = await authorize(req),
      b = req.body,
      name = string(b.name, 100),
      source = string(b.source, 300);
    if (typeof b.data !== "string" || b.data.length > 8 * 1024 * 1024)
      fail(400, "素材过大");
    const input = Buffer.from(b.data, "base64");
    const pipeline = sharp(input, {
      limitInputPixels: 30_000_000,
      failOn: "error",
    });
    let result: Buffer;
    try {
      const prefix = input
        .subarray(0, 256)
        .toString("utf8")
        .replace(/^\uFEFF/, "")
        .trimStart();
      if (prefix.startsWith("<")) validateMapSvg(input);
      const meta = await pipeline.metadata();
      if (
        !["png", "jpeg", "webp", "svg"].includes(meta.format || "") ||
        (meta.format === "svg" && !prefix.startsWith("<"))
      )
        fail(400, "请选择 PNG、JPEG、WebP 图片或静态 SVG 地图");
      result = await pipeline
        .rotate()
        .resize(2400, 2400, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer();
    } catch {
      fail(400, "图片格式或尺寸无效");
    }
    const digest = createHash("sha256").update(result).digest("hex");
    await mkdir(directory, { recursive: true });
    const file = join(directory, digest + ".webp");
    try {
      await writeFile(file, result, { flag: "wx", mode: 0o644 });
    } catch (e: any) {
      if (e.code !== "EEXIST") throw e;
    }
    const item = {
      url: "/media/" + digest + ".webp",
      name,
      source,
      bytes: result.length,
      digest,
    };
    await record(item, who);
    return item;
  });
  app.get(prefix, async (req: any) => {
    await authorize(req);
    return list();
  });
  if (serve)
    app.get("/media/:name", async (req: any, reply: any) => {
      const name = req.params.name;
      if (!/^[0-9a-f]{64}\.webp$/.test(name)) fail(404, "素材不存在");
      try {
        const data = await readFile(join(directory, name));
        return reply
          .type("image/webp")
          .header("Cache-Control", "public,max-age=31536000,immutable")
          .send(data);
      } catch {
        fail(404, "素材未预载");
      }
    });
}
