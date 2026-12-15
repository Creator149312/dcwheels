export async function loadImageSafe(src) {
  if (!src || typeof src !== "string") return null;

  if (src.startsWith("data:")) {
    return new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = src;
    });
  }

  try {
    const response = await fetch(src, { mode: "cors" });
    if (response.ok) {
      const blobUrl = URL.createObjectURL(await response.blob());
      return new Promise((resolve) => {
        const image = new Image();
        image.onload = () => {
          URL.revokeObjectURL(blobUrl);
          resolve(image);
        };
        image.onerror = () => {
          URL.revokeObjectURL(blobUrl);
          resolve(null);
        };
        image.src = blobUrl;
      });
    }
  } catch {
    // Fall through to the anonymous image request for hosts that reject CORS fetches.
  }

  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}
