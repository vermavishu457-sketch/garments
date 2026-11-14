'use client';

/** CONTRACT (implemented by the admin content module; used by the product editor and the page builder). */
export type PickedMedia = {
  url: string;
  alt: string;
  width?: number;
  height?: number;
  blurhash?: string | null;
};

/** Pick one file from the media library (or upload a new one). Alt text is required for images. */
export function MediaPicker(_props: {
  value: PickedMedia | null;
  onChange: (media: PickedMedia | null) => void;
  label?: string;
  kind?: 'image' | 'video' | 'document';
}) {
  return null;
}

/** Pick several images, drag to reorder, edit alt text. */
export function MediaGalleryPicker(_props: {
  value: PickedMedia[];
  onChange: (media: PickedMedia[]) => void;
  max?: number;
}) {
  return null;
}
