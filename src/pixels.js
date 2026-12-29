import { PNG } from 'pngjs';

/** Differences this small in a color channel (0 to 255) cannot be seen. */
const INVISIBLE_DIFFERENCE = 8;

/** Compares two PNG images. Changes inside the `ignore` area do not count. */
export function looksTheSame(first, second, ignore = null) {
  if (first.equals(second)) return true;
  const a = PNG.sync.read(first);
  const b = PNG.sync.read(second);
  if (a.width !== b.width || a.height !== b.height) return false;
  for (let index = 0; index < a.data.length; index++) {
    if (Math.abs(a.data[index] - b.data[index]) <= INVISIBLE_DIFFERENCE) continue;
    const pixel = index >> 2;
    const x = pixel % a.width;
    const y = Math.floor(pixel / a.width);
    const isIgnored =
      ignore && x >= ignore.x && x < ignore.x + ignore.width && y >= ignore.y && y < ignore.y + ignore.height;
    if (!isIgnored) return false;
  }
  return true;
}

/**
 * Says whether focus changes something on a page that moves by itself. Each pair is the screen with and without focus.
 * A real sign of focus is there in every pair, in the same place and with the same colors.
 */
export function changesEveryTime(pairs, ignore = null) {
  const images = pairs.flat().map((image) => PNG.sync.read(image));
  const [{ width, data }] = images;
  if (images.some((image) => image.data.length !== data.length)) return true;
  const isSame = (index, first, second) =>
    [0, 1, 2].every((channel) => Math.abs(first.data[index + channel] - second.data[index + channel]) <= INVISIBLE_DIFFERENCE);
  const [focused, unfocused] = images;
  for (let index = 0; index < data.length; index += 4) {
    if (isSame(index, focused, unfocused)) continue;
    const x = (index >> 2) % width;
    const y = Math.floor((index >> 2) / width);
    if (ignore && x >= ignore.x && x < ignore.x + ignore.width && y >= ignore.y && y < ignore.y + ignore.height) continue;
    if (images.every((image, position) => isSame(index, image, position % 2 ? unfocused : focused))) return true;
  }
  return false;
}
