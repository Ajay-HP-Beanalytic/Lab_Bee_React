import axios from "axios";
import { serverBaseAddress } from "../../Pages/APIPage";
import { PHOTO_PLACES } from "../../Reports/reportLayouts";

// Report photos: prepared in the browser (turned upright, big phone photos shrunk; graphs are
// never shrunk), stored on the server per report, and loaded as data URLs when a report is generated.

export const PHASES = PHOTO_PLACES;

const MAX_EDGE = 2000; // px on the long side: sharp in print at the sizes reports use
const SMALL_EDGE = 700; // below this a photo may print blurred at full width
const KEEP_BYTES = 900 * 1024; // smaller JPG/PNG files are kept as they are

const loadBitmap = async (file) => {
  try {
    // turns phone photos upright (EXIF orientation)
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`${file.name}: this image can't be read`));
      };
      img.src = url;
    });
  }
};

/**
 * Get a photo ready to upload: HEIC refused (save as JPG), big photos shrunk to 2000 px on
 * the long side as JPG, small ones kept and flagged.
 * @returns {Promise<{file: Blob, name: string, width: number, height: number, small: boolean, resized: boolean}>}
 */
export async function preparePhoto(file) {
  if (/\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type)) {
    throw new Error(`${file.name}: HEIC photos can't be used. Set the phone camera to "Most compatible" (JPG) or convert the photo.`);
  }
  if (!/^image\/(jpeg|png|webp|bmp|gif)$/i.test(file.type)) throw new Error(`${file.name}: not a photo (JPG or PNG)`);
  const bmp = await loadBitmap(file);
  const w = bmp.width;
  const h = bmp.height;
  const long = Math.max(w, h);
  const keep = long <= MAX_EDGE && file.size <= KEEP_BYTES && /^image\/(jpeg|png)$/i.test(file.type);
  if (keep) {
    bmp.close?.();
    return { file, name: file.name, width: w, height: h, small: long < SMALL_EDGE, resized: false };
  }
  const k = Math.min(1, MAX_EDGE / long);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff"; // transparent PNGs get a white background in JPG
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  return {
    file: blob,
    name: file.name.replace(/\.[^.]+$/, "") + ".jpg",
    width: canvas.width,
    height: canvas.height,
    small: long < SMALL_EDGE,
    resized: k < 1,
  };
}

const MAX_GRAPH_BYTES = 25 * 1024 * 1024; // the server's limit for one file

// How a JPG is turned (EXIF orientation, 1 = upright): Word ignores it when the report is made
const jpegOrientation = async (file) => {
  const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return 1;
  try {
    let at = 2;
    while (at + 4 < v.byteLength) {
      const marker = v.getUint16(at);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return 1;
      if (marker === 0xffe1 && v.getUint32(at + 4) === 0x45786966) {
        const tiff = at + 10;
        const little = v.getUint16(tiff) === 0x4949;
        const ifd = tiff + v.getUint32(tiff + 4, little);
        const n = v.getUint16(ifd, little);
        for (let i = 0; i < n; i++) {
          const entry = ifd + 2 + i * 12;
          if (v.getUint16(entry, little) === 0x0112) return v.getUint16(entry + 8, little) || 1;
        }
        return 1;
      }
      at += 2 + v.getUint16(at + 2);
    }
  } catch {
    // cut-off or odd EXIF data: taken as upright
  }
  return 1;
};

/**
 * A graph image ready to upload, with the quality it came with: a JPG or PNG goes up exactly as
 * it is. Only what Word can't show as it is gets redrawn, at full size: other formats as PNG
 * (no loss), a phone photo lying on its side as a JPG of the best quality.
 */
async function prepareGraphImage(file) {
  if (/\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type)) {
    throw new Error(`${file.name}: HEIC photos can't be used. Save the graph as PNG or JPG.`);
  }
  if (!/^image\/(jpeg|png|webp|bmp|gif)$/i.test(file.type)) throw new Error(`${file.name}: not an image (PNG or JPG) or a Word file`);
  const bmp = await loadBitmap(file);
  const width = bmp.width;
  const height = bmp.height;
  const isJpeg = /jpeg/i.test(file.type);
  const asItIs = /png/i.test(file.type) || (isJpeg && (await jpegOrientation(file)) === 1);
  const out = { file, name: file.name, width, height, small: Math.max(width, height) < SMALL_EDGE, resized: false };
  if (!asItIs) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d").drawImage(bmp, 0, 0);
    out.file = await new Promise((resolve) => (isJpeg ? canvas.toBlob(resolve, "image/jpeg", 1) : canvas.toBlob(resolve, "image/png")));
    out.name = `${file.name.replace(/\.[^.]+$/, "")}.${isJpeg ? "jpg" : "png"}`;
  }
  bmp.close?.();
  if (!out.file) throw new Error(`${file.name}: this image can't be read`);
  if (out.file.size > MAX_GRAPH_BYTES) throw new Error(`${file.name}: the file is too big (25 MB at most)`);
  return out;
}

/** A graph or test document ready to upload: an image (kept as sharp as it is) or a Word file (the server turns .doc into .docx) */
export async function prepareGraphFile(file) {
  if (/\.docx?$/i.test(file.name)) {
    if (file.size > MAX_GRAPH_BYTES) throw new Error(`${file.name}: the file is too big (25 MB at most)`);
    return { file, name: file.name };
  }
  if (/\.pdf$/i.test(file.name)) throw new Error(`${file.name}: a PDF can't be copied into the report. Add its pages as images, or the Word file.`);
  return prepareGraphImage(file);
}

export const listPhotos = (testDetailId) =>
  axios.get(`${serverBaseAddress}/api/ts1/reports/${testDetailId}/photos`).then((r) => r.data.photos || []);

/**
 * Upload prepared photos in batches of 6 (onProgress(done, total)). A label (e.g. a sample serial
 * number) goes on every photo of the upload, printed above or below it (labelPlace top / bottom,
 * labelAlign left / center / right).
 */
export async function uploadPhotos(testDetailId, prepared, { phase, group, layout, label, labelPlace, labelAlign }, onProgress = () => {}) {
  let done = 0;
  for (let i = 0; i < prepared.length; i += 6) {
    const form = new FormData();
    form.append("phase", phase);
    if (group) form.append("group", group);
    if (layout) form.append("layout", layout);
    if (label) {
      form.append("label", label);
      form.append("labelPlace", labelPlace || "top");
      form.append("labelAlign", labelAlign || "center");
    }
    for (const p of prepared.slice(i, i + 6)) form.append("files", p.file, p.name);
    await axios.post(`${serverBaseAddress}/api/ts1/reports/${testDetailId}/photos`, form, { timeout: 5 * 60 * 1000 });
    done = Math.min(prepared.length, i + 6);
    onProgress(done, prepared.length);
  }
}

export const updatePhoto = (id, patch) => axios.put(`${serverBaseAddress}/api/ts1/report-photos/${id}`, patch).then((r) => r.data);
export const deletePhoto = (id) => axios.delete(`${serverBaseAddress}/api/ts1/report-photos/${id}`);
/** items in the new order: [{ id, group? }] (a group moves the photo to that sample) */
export const reorderPhotos = (testDetailId, phase, items) =>
  axios.post(`${serverBaseAddress}/api/ts1/reports/${testDetailId}/photos/order`, { phase, items });

const blobOf = (id) => axios.get(`${serverBaseAddress}/api/ts1/report-photos/${id}/file`, { responseType: "blob" }).then((r) => r.data);

/** A thumbnail URL (object URL, kept per photo id) */
const thumbs = new Map();
export async function photoThumb(id) {
  if (!thumbs.has(id)) thumbs.set(id, blobOf(id).then((b) => URL.createObjectURL(b)));
  return thumbs.get(id);
}

const dataUrls = new Map();
const toDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Could not read a photo"));
    r.readAsDataURL(blob);
  });

/**
 * The report's photos with their image data, for the report generator: downloaded 6 at a time
 * (a report of hundreds of photos and documents doesn't open hundreds of requests at once), and
 * kept for the next draft / preview
 */
export async function loadReportPhotos(testDetailId) {
  const photos = await listPhotos(testDetailId);
  const out = new Array(photos.length);
  let next = 0;
  const worker = async () => {
    while (next < photos.length) {
      const i = next++;
      const p = photos[i];
      if (!dataUrls.has(p.id)) {
        const loading = blobOf(p.id).then(toDataUrl);
        dataUrls.set(p.id, loading);
        loading.catch(() => dataUrls.delete(p.id)); // tried again next time
      }
      out[i] = { ...p, dataUrl: await dataUrls.get(p.id) };
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, photos.length) }, worker));
  return out;
}
