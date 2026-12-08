// Scan: a photo of something in a church (vestment, icon, statue, symbol…) for the online AI to explain.

export interface ScanImage {
  mime: string;
  /** The photo as base64 (no "data:" prefix), made smaller so it uploads quickly. */
  data: string;
  /** A tiny version for the chat history. */
  thumb: string;
}

export const SCAN_PROMPT =
  'Look at this photo. It was taken by a Catholic seminarian, probably of something in a church or about the faith ' +
  '(a vestment, liturgical object, statue, icon, painting, stained-glass window, symbol, inscription, building or a page of text). ' +
  'Tell him: 1) what it is (name the saint, object, symbol or feast if you can), 2) what it means and how it is used in Catholic ' +
  'faith and liturgy (Latin and Eastern/Syro-Malabar traditions where relevant), 3) any history worth knowing. ' +
  'If it belongs to another religion, explain it accurately and respectfully. If you are not sure what it is, say so clearly ' +
  'and give your best guesses instead of inventing details. If the photo has text, read it and explain it.';

function load(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not open the photo'));
    };
    img.src = url;
  });
}

function draw(img: HTMLImageElement, max: number, quality: number): string {
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

/** Make the photo smaller (about 1024 px) so it is quick to send, and a tiny thumbnail for the chat. */
export async function shrinkImage(file: File): Promise<ScanImage> {
  const img = await load(file);
  return {
    mime: 'image/jpeg',
    data: draw(img, 1024, 0.85).split(',')[1],
    thumb: draw(img, 240, 0.7),
  };
}
