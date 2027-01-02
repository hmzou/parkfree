/**
 * Which stretches of pixels touch, on a picture taken apart into them row by row. `starts` and `ends` say where
 * each one begins and ends, and `firstOn` has the number of the first one on each row, with the end of the list
 * after the last row. Pixels up to `reach` apart touch, to the side as well as up and down.
 * For each stretch, this gives the number of the first one in its group.
 */
export function groupsOf(starts: number[], ends: number[], firstOn: Int32Array, reach: number): Int32Array {
  const group = Int32Array.from(starts, (_, run) => run);
  const rootOf = (run: number) => {
    while (group[run] !== run) {
      group[run] = group[group[run]];
      run = group[run];
    }
    return run;
  };
  const rows = firstOn.length - 1;
  for (let y = 1; y < rows; y++) {
    const end = firstOn[y + 1];
    if (firstOn[y] === end) continue;
    for (let above = Math.max(0, y - reach); above < y; above++) {
      let first = firstOn[above];
      const last = firstOn[above + 1];
      for (let run = firstOn[y]; run < end && first < last; run++) {
        const left = starts[run] - reach;
        const right = ends[run] + reach;
        while (first < last && ends[first] < left) first++;
        for (let other = first; other < last && starts[other] <= right; other++) {
          const a = rootOf(run);
          const b = rootOf(other);
          if (a < b) group[b] = a;
          else group[a] = b;
        }
      }
    }
  }
  for (let run = 0; run < group.length; run++) group[run] = group[group[run]];
  return group;
}
