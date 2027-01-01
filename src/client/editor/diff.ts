export type DiffLineKind = 'same' | 'added' | 'removed';
export interface DiffLine { kind: DiffLineKind; text: string }

/** Bounded line diff for the review panel; very large files use a safe prefix/suffix fallback. */
export function diffLines(before: string, after: string, maxCells = 250_000): DiffLine[] {
  const left = before.split('\n');
  const right = after.split('\n');
  let prefix = 0;
  while (prefix < left.length && prefix < right.length && left[prefix] === right[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < left.length - prefix &&
    suffix < right.length - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) suffix++;

  const middleLeft = left.slice(prefix, left.length - suffix);
  const middleRight = right.slice(prefix, right.length - suffix);
  const result: DiffLine[] = left.slice(0, prefix).map(text => ({ kind: 'same', text }));

  if ((middleLeft.length + 1) * (middleRight.length + 1) > maxCells) {
    result.push(...middleLeft.map(text => ({ kind: 'removed' as const, text })));
    result.push(...middleRight.map(text => ({ kind: 'added' as const, text })));
  } else {
    const width = middleRight.length + 1;
    const table = new Uint32Array((middleLeft.length + 1) * width);
    for (let i = middleLeft.length - 1; i >= 0; i--) {
      for (let j = middleRight.length - 1; j >= 0; j--) {
        const at = i * width + j;
        table[at] = middleLeft[i] === middleRight[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < middleLeft.length && j < middleRight.length) {
      if (middleLeft[i] === middleRight[j]) {
        result.push({ kind: 'same', text: middleLeft[i++] });
        j++;
      } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
        result.push({ kind: 'removed', text: middleLeft[i++] });
      } else {
        result.push({ kind: 'added', text: middleRight[j++] });
      }
    }
    while (i < middleLeft.length) result.push({ kind: 'removed', text: middleLeft[i++] });
    while (j < middleRight.length) result.push({ kind: 'added', text: middleRight[j++] });
  }

  if (suffix) result.push(...left.slice(left.length - suffix).map(text => ({ kind: 'same', text })));
  return result;
}
