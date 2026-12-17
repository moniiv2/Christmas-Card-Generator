import type { PhotoCropState } from "./polaroid-frames";

export interface ProcessedUserPhoto {
  objectUrl: string;
  image: HTMLImageElement;
  naturalWidth: number;
  naturalHeight: number;
  fileName: string;
}

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
const MAX_PROCESSED_DIMENSION = 1400;

export function createDefaultCrop(): PhotoCropState {
  return { zoom: 1, panX: 0, panY: 0 };
}

export function revokeProcessedPhoto(photo: ProcessedUserPhoto | null): void {
  if (photo?.objectUrl) {
    URL.revokeObjectURL(photo.objectUrl);
  }
}

function loadImageFromUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode the selected image."));
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not optimize the uploaded photo."));
      },
      mimeType,
      quality
    );
  });
}

export async function processUploadedPhotoFile(file: File): Promise<ProcessedUserPhoto> {
  const mime = file.type.toLowerCase();
  if (mime && !ALLOWED_MIME_TYPES.has(mime)) {
    throw new Error("Please choose a JPG, PNG, or WebP photo.");
  }
  if (!mime && !ALLOWED_EXTENSIONS.test(file.name)) {
    throw new Error("Unsupported file format. Please choose a JPG, PNG, or WebP photo.");
  }
  if (file.size === 0) {
    throw new Error("That file appears to be empty. Please choose another photo.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error("That photo is larger than 15 MB. Please choose a smaller image.");
  }

  let sourceBitmap: ImageBitmap | null = null;
  let tempRawUrl: string | null = null;

  try {
    let source: CanvasImageSource;
    let srcW: number;
    let srcH: number;

    if (typeof createImageBitmap === "function") {
      try {
        sourceBitmap = await createImageBitmap(file);
        source = sourceBitmap;
        srcW = sourceBitmap.width;
        srcH = sourceBitmap.height;
      } catch {
        tempRawUrl = URL.createObjectURL(file);
        const fallbackImg = await loadImageFromUrl(tempRawUrl);
        source = fallbackImg;
        srcW = fallbackImg.naturalWidth;
        srcH = fallbackImg.naturalHeight;
      }
    } else {
      tempRawUrl = URL.createObjectURL(file);
      const fallbackImg = await loadImageFromUrl(tempRawUrl);
      source = fallbackImg;
      srcW = fallbackImg.naturalWidth;
      srcH = fallbackImg.naturalHeight;
    }

    if (srcW < 1 || srcH < 1) {
      throw new Error("The selected image has invalid dimensions.");
    }

    const longestSide = Math.max(srcW, srcH);
    const scale = longestSide > MAX_PROCESSED_DIMENSION ? MAX_PROCESSED_DIMENSION / longestSide : 1;
    const outW = Math.max(1, Math.round(srcW * scale));
    const outH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Image processing is unavailable in this browser.");
    }

    // Preserve transparency for PNG/WebP, use crisp JPEG for camera roll photos
    const outputMime = mime === "image/png" ? "image/png" : "image/jpeg";
    if (outputMime === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
    }
    ctx.drawImage(source, 0, 0, outW, outH);

    const blob = await canvasToBlob(canvas, outputMime, 0.92);
    const objectUrl = URL.createObjectURL(blob);
    try {
      const processedImg = await loadImageFromUrl(objectUrl);
      return {
        objectUrl,
        image: processedImg,
        naturalWidth: processedImg.naturalWidth,
        naturalHeight: processedImg.naturalHeight,
        fileName: file.name
      };
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      throw err;
    }
  } finally {
    if (sourceBitmap) {
      sourceBitmap.close();
    }
    if (tempRawUrl) {
      URL.revokeObjectURL(tempRawUrl);
    }
  }
}

export function attachCropDragInteraction(
  element: HTMLElement,
  getCrop: () => PhotoCropState,
  onChange: (nextCrop: PhotoCropState) => void
): () => void {
  let activePointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let startPanX = 0;
  let startPanY = 0;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    activePointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    const current = getCrop();
    startPanX = current.panX;
    startPanY = current.panY;
    element.setPointerCapture(event.pointerId);
    element.classList.add("is-dragging");
  };

  const onPointerMove = (event: PointerEvent) => {
    if (activePointerId !== event.pointerId) return;
    const sensitivity = Math.max(48, element.clientWidth * 0.45);
    const dx = (event.clientX - startX) / sensitivity;
    const dy = (event.clientY - startY) / sensitivity;
    const current = getCrop();
    onChange({
      zoom: current.zoom,
      panX: Math.max(-1, Math.min(1, startPanX + dx)),
      panY: Math.max(-1, Math.min(1, startPanY + dy))
    });
  };

  const finishDrag = (event: PointerEvent) => {
    if (activePointerId !== event.pointerId) return;
    activePointerId = null;
    element.classList.remove("is-dragging");
    if (element.hasPointerCapture(event.pointerId)) {
      element.releasePointerCapture(event.pointerId);
    }
  };

  element.addEventListener("pointerdown", onPointerDown);
  element.addEventListener("pointermove", onPointerMove);
  element.addEventListener("pointerup", finishDrag);
  element.addEventListener("pointercancel", finishDrag);

  return () => {
    element.removeEventListener("pointerdown", onPointerDown);
    element.removeEventListener("pointermove", onPointerMove);
    element.removeEventListener("pointerup", finishDrag);
    element.removeEventListener("pointercancel", finishDrag);
  };
}
