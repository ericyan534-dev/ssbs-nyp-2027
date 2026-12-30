import { useEffect, useRef, useState } from "react";

async function scanFrame(
  source: CanvasImageSource,
  width: number,
  height: number,
  canvas: HTMLCanvasElement,
) {
  const { default: decode } = await import("jsqr");
  const ratio = Math.min(1, 1100 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw Error("此浏览器无法读取图片。");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  return decode(pixels.data, pixels.width, pixels.height, {
    inversionAttempts: "attemptBoth",
  })?.data;
}
export function ClaimScanner({ onRead }: { onRead: (value: string) => void }) {
  const [active, setActive] = useState(false),
    [note, inform] = useState(""),
    surface = useRef<HTMLVideoElement>(null),
    handler = useRef(onRead),
    generation = useRef(0);
  handler.current = onRead;
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    if (!active) return;
    let cancelled = false,
      timer: ReturnType<typeof setTimeout>,
      stream: MediaStream | undefined;
    const canvas = document.createElement("canvas");
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = surface.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        async function inspect() {
          if (cancelled) return;
          try {
            if (video!.readyState >= 2) {
              const value = await scanFrame(
                video!,
                video!.videoWidth,
                video!.videoHeight,
                canvas,
              );
              if (cancelled) return;
              if (value) {
                setActive(false);
                handler.current(value);
                inform("已读取二维码。");
                return;
              }
            }
            timer = setTimeout(inspect, 240);
          } catch {
            if (!cancelled) {
              inform("相机读取失败，可以改选图片。");
              setActive(false);
            }
          }
        }
        inspect();
      } catch {
        if (!cancelled) {
          setActive(false);
          inform("无法使用相机。请检查相机权限，或选择凭证图片。");
        }
      }
    }
    start();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      if (surface.current) surface.current.srcObject = null;
    };
  }, [active]);
  async function readPhoto(file?: File) {
    if (!file) return;
    setActive(false);
    const scan = ++generation.current;
    inform("正在识别图片…");
    try {
      if (file.size > 16 * 1024 * 1024)
        throw Error("请选择 16 MB 以内的二维码图片。");
      const image = new Image();
      image.src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(Error("无法读取这张图片。"));
        reader.readAsDataURL(file);
      });
      await image.decode();
      const value = await scanFrame(
        image,
        image.naturalWidth,
        image.naturalHeight,
        document.createElement("canvas"),
      );
      if (scan !== generation.current) return;
      if (!value) throw Error("未能识别二维码。请选用完整、清晰的领取凭证。");
      handler.current(value);
      inform("已读取二维码。");
    } catch (e) {
      if (scan === generation.current)
        inform(e instanceof Error ? e.message : "无法读取这张图片。");
    }
  }
  return (
    <details
      className="claim-scanner"
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          setActive(false);
          generation.current++;
        }
      }}
    >
      <summary>相机或图片扫码</summary>
      <div>
        {!!navigator.mediaDevices?.getUserMedia && (
          <button
            onClick={() => {
              generation.current++;
              inform("");
              setActive(!active);
            }}
          >
            {active ? "关闭相机" : "打开相机"}
          </button>
        )}
        <label className="field">
          选择领取二维码图片
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              readPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {active && (
        <video
          ref={surface}
          muted
          autoPlay
          playsInline
          aria-label="领取凭证扫描画面"
        />
      )}
      {note && <p role="status">{note}</p>}
    </details>
  );
}
