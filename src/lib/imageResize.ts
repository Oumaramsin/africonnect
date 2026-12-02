/*
 * Réduction des photos dans le navigateur avant leur envoi à l'API. L'API ne garde de toute façon
 * qu'une image de 1200 px de côté au plus (backend storageService) : envoyer la photo d'origine
 * (souvent plusieurs Mo) ne fait que rallonger l'envoi. Marge à 1600 px : le redimensionnement
 * final et la vérification du format restent faits par le serveur.
 */

const MAX_DIMENSION = 1600;
const ALREADY_LIGHT_BYTES = 800 * 1024;
const JPEG_QUALITY = 0.85;

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * Renvoie une version allégée de la photo (JPEG, ou PNG pour garder la transparence d'un PNG),
 * sans métadonnées. Le fichier d'origine est renvoyé s'il est déjà léger, si le navigateur ne sait
 * pas le décoder, ou si la version réduite n'est pas plus petite.
 */
export async function shrinkImageFile(file: File): Promise<File> {
  if (typeof window === "undefined" || typeof createImageBitmap !== "function") return file;

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { width, height } = bitmap;
    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    if (scale === 1 && file.size <= ALREADY_LIGHT_BYTES) return file;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const isPng = file.type === "image/png";
    const type = isPng ? "image/png" : "image/jpeg";
    const blob = await toBlob(canvas, type, isPng ? undefined : JPEG_QUALITY);
    if (!blob || blob.type !== type || blob.size >= file.size) return file;

    const baseName = file.name.replace(/\.[^/.]+$/, "") || "photo";
    return new File([blob], `${baseName}.${isPng ? "png" : "jpg"}`, { type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
