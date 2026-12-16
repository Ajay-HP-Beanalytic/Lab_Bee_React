/**
 * Word shrinks pictures when it saves a file and when it makes the PDF, unless the file says not
 * to (File > Options > Advanced: "Do not compress images in file", default resolution "High
 * fidelity"). Reports carry that setting, so graphs stay as sharp as they were uploaded.
 * Same as keepPicturesSharp in Backend/ts1/reportFinalize.js, which does it for the final Word.
 */
import JSZip from "jszip";

/** @param {string} settings - word/settings.xml of a report made by the docx library */
export const sharpPictureSettings = (settings) =>
  String(settings)
    .replace(/<w:settings([^>]*)\/>/, "<w:settings$1></w:settings>")
    .replace(/<w:doNotAutoCompressPictures(?:\s[^>]*)?\/>|<w14:defaultImageDpi(?:\s[^>]*)?\/>/g, "")
    .replace(
      "</w:settings>",
      `<w:doNotAutoCompressPictures/>${/xmlns:w14=/.test(settings) ? '<w14:defaultImageDpi w14:val="32767"/>' : ""}</w:settings>`
    );

/**
 * @param {Blob} blob - the report (.docx)
 * @returns {Promise<Blob>}
 */
export const keepPicturesSharp = async (blob) => {
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const file = zip.file("word/settings.xml");
  if (!file) return blob;
  zip.file("word/settings.xml", sharpPictureSettings(await file.async("string")));
  return zip.generateAsync({
    type: "blob",
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    compression: "DEFLATE",
  });
};
