import sharp from "sharp";

/**
 * Computes a 64-bit difference hash (dHash) as a 16-char lowercase hex string.
 * Resizes image to 9x8 grayscale and compares adjacent horizontal pixel intensities.
 */
export async function computeDHashFromBuffer(input: Buffer): Promise<string> {
  const { data } = await sharp(input)
    .grayscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = "";
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = data[row * 9 + col];
      const right = data[row * 9 + col + 1];
      bits += left > right ? "1" : "0";
    }
  }

  let hex = "";
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

export async function computeDHashFromDataUrl(dataUrl: string): Promise<string> {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Invalid image data URL");
  }
  const base64 = dataUrl.slice(commaIdx + 1);
  const buffer = Buffer.from(base64, "base64");
  return computeDHashFromBuffer(buffer);
}

/**
 * Counts differing bits between two 16-char hex dHashes.
 */
export function hammingDistance(hexA: string, hexB: string): number {
  if (!hexA || !hexB || hexA.length !== hexB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hexA.length; i++) {
    const xor = parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16);
    // Count set bits in 4-bit nibble
    dist +=
      ((xor >> 0) & 1) +
      ((xor >> 1) & 1) +
      ((xor >> 2) & 1) +
      ((xor >> 3) & 1);
  }
  return dist;
}

export const DUPLICATE_HASH_THRESHOLD = 8;
