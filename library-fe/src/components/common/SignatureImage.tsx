import { useEffect, useState } from "react";
import { getAuthHeaders } from "@/api/client";
import { isRenderableSignatureSrc } from "@/utils/imageUrl";

export interface SignatureImageProps {
  src: string | null | undefined;
  alt?: string;
  className?: string;
  onResolvedDataUrl?: (dataUrl: string) => void;
}

export function SignatureImage({
  src,
  alt = "Tanda Tangan Petugas",
  className = "",
  onResolvedDataUrl,
}: SignatureImageProps) {
  const [resolvedSrc, setResolvedSrc] = useState<string | null>(
    src && src.startsWith("data:image/") ? src : src || null
  );

  useEffect(() => {
    if (!src || !isRenderableSignatureSrc(src)) {
      setResolvedSrc(null);
      return;
    }

    if (src.startsWith("data:image/") || src.startsWith("blob:")) {
      setResolvedSrc(src);
      return;
    }

    let cancelled = false;
    setResolvedSrc(src);

    fetch(src, {
      credentials: "include",
      headers: {
        ...getAuthHeaders(),
      },
    })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob || cancelled) return;
        const reader = new FileReader();
        reader.onloadend = () => {
          if (!cancelled && typeof reader.result === "string") {
            setResolvedSrc(reader.result);
            onResolvedDataUrl?.(reader.result);
          }
        };
        reader.readAsDataURL(blob);
      })
      .catch(() => {
        // Keep URL fallback for cookie-authenticated img tags
      });

    return () => {
      cancelled = true;
    };
  }, [src, onResolvedDataUrl]);

  if (!resolvedSrc) return null;

  return <img src={resolvedSrc} alt={alt} className={className} />;
}

export default SignatureImage;
