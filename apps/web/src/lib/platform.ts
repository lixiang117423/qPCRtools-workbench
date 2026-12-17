import { jsPDF } from 'jspdf';
import 'svg2pdf.js';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
  }
}

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!window.__TAURI_INTERNALS__?.invoke) {
    throw new Error('Tauri runtime unavailable');
  }
  return window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return window.btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = window.atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/** 统一保存二进制或文本文件（Tauri 走原生对话框原子写入，Web 走 Blob 下载） */
export async function saveBytesFile(
  defaultName: string,
  bytes: Uint8Array,
  mimeType: string
): Promise<boolean> {
  if (isTauriDesktop()) {
    const saved = await tauriInvoke<boolean>('save_file_bytes', {
      defaultName,
      base64Data: uint8ToBase64(bytes),
    });
    return saved;
  }
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([ab], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return true;
}

export async function saveTextFile(
  defaultName: string,
  content: string,
  mimeType = 'text/plain;charset=utf-8'
): Promise<boolean> {
  const encoder = new TextEncoder();
  return saveBytesFile(defaultName, encoder.encode(content), mimeType);
}

export async function openProjectJsonFile(): Promise<{ name: string; text: string } | null> {
  if (isTauriDesktop()) {
    const res = await tauriInvoke<{ name: string; base64Data: string } | null>('open_project_file');
    if (!res) return null;
    const decoder = new TextDecoder('utf-8');
    return { name: res.name, text: decoder.decode(base64ToUint8(res.base64Data)) };
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.qpcrproj,.json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const text = await file.text();
      resolve({ name: file.name, text });
    };
    input.click();
  });
}

/** 将真矢量 SVG 按精确物理 cm 与目标 DPI (300/600) 离屏光栅化为 PNG */
export async function svgToPngBytes(
  svgString: string,
  widthCm: number,
  heightCm: number,
  dpi = 300
): Promise<Uint8Array> {
  const widthPx = Math.round((widthCm / 2.54) * dpi);
  const heightPx = Math.round((heightCm / 2.54) * dpi);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = (e) => reject(e);
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
    });
    return new Uint8Array(await pngBlob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 将真矢量 SVG 无损转为真矢量 PDF（使用 jsPDF + svg2pdf.js，文字可选中、线条无锯齿） */
export async function svgToVectorPdfBytes(
  svgString: string,
  widthCm: number,
  heightCm: number
): Promise<Uint8Array> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgString, 'image/svg+xml');
  const svgEl = doc.documentElement;
  const orientation = widthCm >= heightCm ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation,
    unit: 'cm',
    format: [widthCm, heightCm],
  });
  await (pdf as unknown as { svg: (el: Element, opts: Record<string, number>) => Promise<void> }).svg(svgEl, {
    x: 0,
    y: 0,
    width: widthCm,
    height: heightCm,
  });
  const ab = pdf.output('arraybuffer');
  return new Uint8Array(ab);
}
