export type DiffLineKind = 'same' | 'added' | 'removed';
export interface DiffLine { kind: DiffLineKind; text: string }

/** Bounded line diff for the review panel; very large files use a safe prefix/suffix fallback. */
export function diffLines(before: string, after: string, maxCells = 250_000): DiffLine[] {
  const left = before.split('\n');
  const right = after.split('\n');
  const leftAt = (index: number) => left[index] ?? '';
  const rightAt = (index: number) => right[index] ?? '';
  let prefix = 0;
  while (prefix < left.length && prefix < right.length && leftAt(prefix) === rightAt(prefix)) prefix++;
  let suffix = 0;
  while (
    suffix < left.length - prefix &&
    suffix < right.length - prefix &&
    leftAt(left.length - 1 - suffix) === rightAt(right.length - 1 - suffix)
  ) suffix++;

  const middleLeft = left.slice(prefix, left.length - suffix);
  const middleRight = right.slice(prefix, right.length - suffix);
  const result: DiffLine[] = left.slice(0, prefix).map((text): DiffLine => ({ kind: 'same', text }));

  if ((middleLeft.length + 1) * (middleRight.length + 1) > maxCells) {
    result.push(...middleLeft.map((text): DiffLine => ({ kind: 'removed', text })));
    result.push(...middleRight.map((text): DiffLine => ({ kind: 'added', text })));
  } else {
    const width = middleRight.length + 1;
    const table = new Uint32Array((middleLeft.length + 1) * width);
    const cell = (row: number, column: number) => table[row * width + column] ?? 0;
    for (let i = middleLeft.length - 1; i >= 0; i--) {
      for (let j = middleRight.length - 1; j >= 0; j--) {
        const at = i * width + j;
        table[at] = middleLeft[i] === middleRight[j]
          ? cell(i + 1, j + 1) + 1
          : Math.max(cell(i + 1, j), cell(i, j + 1));
      }
    }
    let i = 0;
    let j = 0;
    while (i < middleLeft.length && j < middleRight.length) {
      if (middleLeft[i] === middleRight[j]) {
        result.push({ kind: 'same', text: middleLeft[i] ?? '' });
        i++;j++;
      } else if (cell(i + 1, j) >= cell(i, j + 1)) {
        result.push({ kind: 'removed', text: middleLeft[i] ?? '' });
        i++;
      } else {
        result.push({ kind: 'added', text: middleRight[j] ?? '' });
        j++;
      }
    }
    while (i < middleLeft.length) result.push({ kind: 'removed', text: middleLeft[i++] ?? '' });
    while (j < middleRight.length) result.push({ kind: 'added', text: middleRight[j++] ?? '' });
  }

  if (suffix) result.push(...left.slice(left.length - suffix).map((text): DiffLine => ({ kind: 'same', text })));
  return result;
}
