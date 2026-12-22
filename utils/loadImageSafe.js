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

  if (/^https?:\/\//i.test(src)) {
    const proxiedSrc = `/api/image-proxy?url=${encodeURIComponent(src)}`;
    const proxied = await new Promise((resolve) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => resolve(null);
      image.src = proxiedSrc;
    });
    if (proxied) return proxied;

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
      // Fall through to the anonymous image request.
    }
  }

  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}
