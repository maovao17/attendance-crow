import { makeTimetable, parseTimeRange, parseWeekday, type ImportedTimetable } from "./timetable-import.ts";

export type Raster = { width: number; height: number; data: Uint8Array | Uint8ClampedArray; channels: 1 | 4 };
export type Crop = { left: number; top: number; width: number; height: number };
export type CellText = { text: string; confidence: number };
export type ReadCell = (crop: Crop) => Promise<CellText>;

function gray(raster: Raster, x: number, y: number): number {
  const index = (y * raster.width + x) * raster.channels;
  if (raster.channels === 1) return raster.data[index];
  return raster.data[index] * 0.299 + raster.data[index + 1] * 0.587 + raster.data[index + 2] * 0.114;
}

function groupedPositions(flags: boolean[]): number[] {
  const positions: number[] = [];
  for (let index = 0; index < flags.length;) {
    if (!flags[index]) { index++; continue; }
    const start = index;
    while (index < flags.length && flags[index]) index++;
    positions.push(Math.round((start + index - 1) / 2));
  }
  return positions;
}

export function horizontalLines(raster: Raster): number[] {
  const flags = Array.from({ length: raster.height }, (_, y) => {
    let dark = 0;
    for (let x = 5; x < raster.width - 5; x++) if (gray(raster, x, y) < 180) dark++;
    return dark >= (raster.width - 10) * 0.65;
  });
  return groupedPositions(flags);
}

export function verticalLines(raster: Raster, top: number, bottom: number): number[] {
  const start = Math.max(0, top + 4);
  const end = Math.min(raster.height, bottom - 4);
  if (end - start < 10) return [];
  const flags = Array.from({ length: raster.width }, (_, x) => {
    let dark = 0;
    for (let y = start; y < end; y++) if (gray(raster, x, y) < 180) dark++;
    // Letter stems can fill most of a short timetable row. A ruling has to
    // continue almost the entire height of the band.
    return dark >= (end - start) * 0.92;
  });
  return groupedPositions(flags);
}

// Pale and coloured grids often have rulings that are lighter than the text.
// Compare adjacent scanlines instead of requiring a dark, black border.
function horizontalEdges(raster: Raster): number[] {
  const hits: { position: number; strength: number }[] = [];
  for (let y = 1; y < raster.height; y++) {
    let change = 0, ink = 0;
    for (let x = 5; x < raster.width - 5; x++) {
      const value = gray(raster, x, y);
      change += Math.abs(value - gray(raster, x, y - 1));
      if (value < 240) ink++;
    }
    const width = Math.max(1, raster.width - 10);
    const strength = change / width;
    if (strength > 30 && ink / width > 0.6) hits.push({ position: y, strength });
  }
  const groups: typeof hits[] = [];
  for (const hit of hits) {
    const group = groups.at(-1);
    if (group && hit.position - group.at(-1)!.position < 4) group.push(hit);
    else groups.push([hit]);
  }
  return [0, ...groups.map((group) => group.reduce((best, hit) => hit.strength > best.strength ? hit : best).position)];
}

function paleVerticalLines(raster: Raster, top: number, bottom: number): number[] {
  const start = Math.max(0, top + 3), end = Math.min(raster.height, bottom - 3);
  if (end - start < 20) return [];
  const flags = Array.from({ length: raster.width }, (_, x) => {
    let ink = 0;
    for (let y = start; y < end; y++) if (gray(raster, x, y) < 240) ink++;
    return ink / (end - start) > 0.9;
  });
  const lines: number[] = [];
  for (let x = 0; x < flags.length;) {
    if (!flags[x]) { x++; continue; }
    const first = x;
    while (x < flags.length && flags[x]) x++;
    if (x - first <= 7) lines.push(Math.round((first + x - 1) / 2));
  }
  return lines;
}

function cropBetween(left: number, right: number, top: number, bottom: number): Crop | null {
  const width = right - left - 4;
  const height = bottom - top - 4;
  return width > 12 && height > 8 ? { left: left + 2, top: top + 2, width, height } : null;
}

type Column = { left: number; right: number; start: string; end: string; inferred: boolean };
type Row = { top: number; bottom: number; weekday: number | null; inferred: boolean; columns?: Column[] };
function minutes(time: string): number { const [hour, minute] = time.split(":").map(Number); return hour * 60 + minute; }
function clock(total: number): string { return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`; }

function paleHorizontalLines(raster: Raster, top: number): number[] {
  const flags = Array.from({ length: Math.max(0, raster.height - top) }, (_, index) => {
    const y = top + index;
    let dark = 0;
    for (let x = 5; x < raster.width - 5; x++) if (gray(raster, x, y) < 220) dark++;
    return dark >= (raster.width - 10) * 0.65;
  });
  return groupedPositions(flags).map((position) => position + top);
}

function verticalEdgeLines(raster: Raster, top: number, bottom: number): { position: number; strength: number }[] {
  const start = Math.max(0, top + 4), end = Math.min(raster.height, bottom - 4);
  if (end - start < 10) return [];
  const hits: { position: number; strength: number }[] = [];
  for (let x = 1; x < raster.width; x++) {
    let change = 0;
    for (let y = start; y < end; y++) change += Math.abs(gray(raster, x, y) - gray(raster, x - 1, y));
    const strength = change / (end - start);
    if (strength > 40) hits.push({ position: x, strength });
  }
  const groups: typeof hits[] = [];
  for (const hit of hits) {
    const group = groups.at(-1);
    if (group && hit.position - group.at(-1)!.position < 4) group.push(hit);
    else groups.push([hit]);
  }
  return groups.map((group) => group.reduce((best, hit) => hit.strength > best.strength ? hit : best));
}

function regularVerticalEdgeLines(raster: Raster, top: number, bottom: number): number[] {
  const candidates = verticalEdgeLines(raster, top, bottom);
  let bestPositions: number[] = [];
  let bestStrength = Number.NEGATIVE_INFINITY;
  let bestDeviation = Number.POSITIVE_INFINITY;
  const visit = (path: typeof candidates, score: number) => {
    if (path.length >= 5) {
      const gaps = path.slice(1).map((hit, index) => hit.position - path[index].position).sort((a, b) => a - b);
      const typicalGap = gaps[Math.floor(gaps.length / 2)];
      const deviation = gaps.reduce((total, gap) => total + Math.abs(gap - typicalGap), 0);
      if (path.length > bestPositions.length || (path.length === bestPositions.length && (deviation < bestDeviation || (deviation === bestDeviation && score > bestStrength)))) {
        bestPositions = path.map((hit) => hit.position);
        bestStrength = score;
        bestDeviation = deviation;
      }
    }
    const last = path.at(-1);
    if (!last) return;
    for (const candidate of candidates) {
      const gap = candidate.position - last.position;
      if (gap >= 60 && gap <= 220) visit([...path, candidate], score + candidate.strength);
    }
  };
  for (const candidate of candidates) visit([candidate], candidate.strength);
  return bestPositions;
}

function repeatedHeader(text: string): boolean {
  return /\bday\b[\s/|&-]*\btime\b|\btime\b[\s/|&-]*\bday\b/i.test(text);
}

function gridTimeRange(text: string) {
  return parseTimeRange(text.replace(/\bfo\b/gi, "to"));
}

function inferMissingColumns(detected: (Column | null)[], positions: number[]): { columns: Column[]; count: number } {
  const allColumns = [...detected];
  const durations = allColumns.filter((column): column is Column => !!column).map((column) => minutes(column.end) - minutes(column.start));
  const typicalDuration = durations.length ? durations.sort((a, b) => a - b)[Math.floor(durations.length / 2)] : 50;
  let count = 0;
  for (let index = 0; index < allColumns.length;) {
    if (allColumns[index]) { index++; continue; }
    const first = index;
    while (index < allColumns.length && !allColumns[index]) index++;
    const missing = index - first;
    count += missing;
    const previous = allColumns[first - 1];
    const next = allColumns[index];
    if (!previous && !next) continue;
    const leftTime = previous ? minutes(previous.end) : minutes(next!.start) - typicalDuration * missing;
    const rightTime = next ? minutes(next.start) : leftTime + typicalDuration * missing;
    const step = Math.max(1, Math.round((rightTime - leftTime) / missing));
    for (let offset = 0; offset < missing; offset++) {
      const start = Math.max(0, leftTime + step * offset);
      const end = Math.max(start + 1, offset === missing - 1 ? rightTime : leftTime + step * (offset + 1));
      allColumns[first + offset] = { left: positions[first + offset], right: positions[first + offset + 1], start: clock(start), end: clock(end), inferred: true };
    }
  }
  return { columns: allColumns.filter((column): column is Column => !!column), count };
}

async function extractWeekdayRows(raster: Raster, readCell: ReadCell): Promise<ImportedTimetable | null> {
  const horizontal = horizontalLines(raster);
  const bands = horizontal.slice(0, -1).map((top, index) => ({ top, bottom: horizontal[index + 1] })).filter((band) => band.bottom - band.top >= 18);
  const choices = bands.map((band, index) => ({ index, lines: verticalLines(raster, band.top, band.bottom) }));
  const maxLines = choices.length ? Math.max(...choices.map((choice) => choice.lines.length)) : 0;
  let headerBand: { top: number; bottom: number } | null = null;
  let boundaries: number[] = [];
  let headerIndex = -1;
  let paleLayout = false;
  if (maxLines >= 4) {
    const header = choices.find((choice) => choice.lines.length === maxLines)!;
    headerBand = bands[header.index];
    boundaries = header.lines;
    headerIndex = header.index;
    let readableTimes = 0;
    for (let index = 1; index < boundaries.length - 1; index++) {
      const crop = cropBetween(boundaries[index], boundaries[index + 1], headerBand.top, headerBand.bottom);
      const reading = crop ? await readCell(crop) : { text: "", confidence: 0 };
      if (gridTimeRange(reading.text)) readableTimes++;
    }
    if (readableTimes < 1) {
      headerBand = null;
      boundaries = [];
      headerIndex = -1;
    }
  }
  if (!headerBand) {
    const edges = horizontalEdges(raster).filter((edge) => edge > 0 && edge < raster.height);
    let best: { band: { top: number; bottom: number }; lines: number[] } | null = null;
    for (let start = 0; start < edges.length - 1; start++) {
      for (let end = start + 1; end < edges.length; end++) {
        const band = { top: edges[start], bottom: edges[end] };
        if (band.bottom - band.top < 24 || band.bottom - band.top > 100) continue;
        const lines = regularVerticalEdgeLines(raster, band.top, band.bottom);
        if (lines.length < 5) continue;
        let readableTimes = 0;
        for (let index = 1; index < lines.length - 1; index++) {
          const crop = cropBetween(lines[index], lines[index + 1], band.top, band.bottom);
          const reading = crop ? await readCell(crop) : { text: "", confidence: 0 };
          if (gridTimeRange(reading.text)) readableTimes++;
        }
        if (readableTimes >= 2 && !best) best = { band, lines };
      }
    }
    if (!best) return null;
    headerBand = best.band;
    boundaries = best.lines;
    paleLayout = true;
  }
  if (!headerBand) return null;
  const dayBoundary = boundaries[1];
  const allColumns: (Column | null)[] = [];
  const notes: string[] = [];
  for (let index = 1; index < boundaries.length - 1; index++) {
    const left = boundaries[index];
    const right = boundaries[index + 1];
    const crop = cropBetween(left, right, headerBand.top, headerBand.bottom);
    const reading = crop ? await readCell(crop) : { text: "", confidence: 0 };
    const range = gridTimeRange(reading.text);
    allColumns.push(range ? { left, right, ...range, inferred: reading.confidence < 65 } : null);
    if (range && reading.confidence < 65) notes.push(`A time header near ${range.start} was unclear; check highlighted sessions.`);
  }
  const inferredInitial = inferMissingColumns(allColumns, boundaries.slice(1));
  if (inferredInitial.count) notes.push(`${inferredInitial.count} time ${inferredInitial.count === 1 ? "header was" : "headers were"} unclear; choose the correct detected time in the highlighted rows.`);
  const columns = inferredInitial.columns;
  if (columns.length < 2) return null;

  let rowBands: { top: number; bottom: number }[];
  if (paleLayout) {
    const rowEdges = [...new Set([headerBand.bottom, ...paleHorizontalLines(raster, headerBand.bottom + 3), ...horizontalEdges(raster).filter((edge) => edge > headerBand!.bottom + 3), raster.height])].sort((a, b) => a - b);
    rowBands = rowEdges.slice(0, -1).map((top, index) => ({ top, bottom: rowEdges[index + 1] }));
  } else rowBands = bands.slice(headerIndex + 1);
  rowBands = rowBands.filter((band) => band.bottom - band.top >= 18);
  if (rowBands.length < 2) return null;
  const rows: Row[] = [];
  let alternateColumns: Column[] | undefined;
  for (const band of rowBands) {
    const crop = cropBetween(boundaries[0], dayBoundary, band.top, band.bottom);
    const reading = crop ? await readCell(crop) : { text: "", confidence: 0 };
    if (repeatedHeader(reading.text)) {
      const points = boundaries;
      const detected: (Column | null)[] = [];
      for (let index = 1; index < points.length - 1; index++) {
        const left = points[index], right = points[index + 1];
        if (right - left < 25) { detected.push(null); continue; }
        const cell = cropBetween(left, right, band.top, band.bottom);
        const header = cell ? await readCell(cell) : { text: "", confidence: 0 };
        const range = gridTimeRange(header.text);
        detected.push(range ? { left, right, ...range, inferred: header.confidence < 65 } : null);
      }
      if (detected.some(Boolean)) {
        const inferredRepeated = inferMissingColumns(detected, points.slice(1));
        alternateColumns = inferredRepeated.columns;
        if (inferredRepeated.count) notes.push(`${inferredRepeated.count} repeated time ${inferredRepeated.count === 1 ? "header was" : "headers were"} unclear; check the highlighted sessions.`);
      }
      continue;
    }
    rows.push({ ...band, weekday: parseWeekday(reading.text), inferred: false, ...(alternateColumns ? { columns: alternateColumns } : {}) });
  }
  const anchors = rows.map((row, index) => row.weekday === null ? null : index).filter((index): index is number => index !== null);
  if (!anchors.length) return null;
  for (let index = 0; index < rows.length; index++) {
    if (rows[index].weekday !== null) continue;
    const nearest = anchors.length ? anchors.reduce((best, candidate) => Math.abs(candidate - index) < Math.abs(best - index) ? candidate : best) : 0;
    rows[index].weekday = anchors.length ? (rows[nearest].weekday! + index - nearest + 70) % 7 : (index + 1) % 7;
    rows[index].inferred = true;
    notes.push(`The weekday for row ${index + 1} was inferred as ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][rows[index].weekday!]}.`);
  }

  const entries: { weekday: number; start: string; end: string; name: string; review?: string; spanPeriods?: number; timeOptions?: { start: string; end: string }[] }[] = [];
  const readings: { row: Row; cells: { left: number; right: number; covered: Column[]; reading: CellText; name: string }[] }[] = [];
  for (const row of rows) {
    const rowBoundaries = paleLayout ? paleVerticalLines(raster, row.top, row.bottom) : verticalLines(raster, row.top, row.bottom);
    // Use the row's own rulings: adding every header edge here splits merged
    // sessions into fragments and makes their text unreadable to OCR.
    const points = [...new Set([...rowBoundaries, boundaries[0], dayBoundary, boundaries.at(-1)!])].sort((a, b) => a - b);
    const rowCells: { left: number; right: number; covered: Column[]; reading: CellText; name: string }[] = [];
    for (let index = 0; index < points.length - 1; index++) {
      const left = points[index];
      const right = points[index + 1];
      if (left < dayBoundary - 3 || right - left < 25) continue;
      const covered = (row.columns ?? columns).filter((column) => Math.max(0, Math.min(right, column.right) - Math.max(left, column.left)) > (column.right - column.left) * 0.55);
      if (!covered.length) continue;
      const crop = cropBetween(left, right, row.top, row.bottom);
      if (!crop) continue;
      const reading = await readCell(crop);
      const name = reading.text.replace(/\((?:8|B)\s*([12])\)/gi, "(B$1)").replace(/Lab[i|]B([12])\)/gi, "Lab(B$1)").replace(/\s+/g, " ").replace(/^[\s|.,:;]+|[\s|.,:;]+$/g, "").trim();
      rowCells.push({ left, right, covered, reading, name });
    }
    readings.push({ row, cells: rowCells });
  }
  // A lunch cell is often merged vertically through the whole week. Its OCR
  // text may appear in only one row; exclude its header column for all days.
  const widths = columns.map((column) => column.right - column.left).sort((a, b) => a - b);
  const usualWidth = widths[Math.floor(widths.length / 2)];
  const breakColumns = new Set(columns.filter((column) =>
    (column.inferred && minutes(column.end) - minutes(column.start) <= 25 && column.right - column.left < usualWidth * 0.8)
    || readings.some(({ cells }) => cells.some((cell) => /\b(?:lunch|break|recess)\b/i.test(cell.name) && cell.covered.includes(column))),
  ));
  const detectedTimes = columns.filter((column) => !column.inferred && !breakColumns.has(column)).map(({ start, end }) => ({ start, end }));
  for (const { row, cells } of readings) {
    for (const { covered, reading, name } of cells) {
      if (covered.some((column) => breakColumns.has(column))) continue;
      if (!name || reading.confidence < 25 || /\b(?:break|recess|lunch|holiday)\b/i.test(name) || /^(?:free|off)$/i.test(name)) continue;
      const review: string[] = [];
      if (row.inferred) review.push("Weekday inferred from nearby rows");
      if (covered.some((column) => column.inferred)) review.push("Period time inferred from adjacent columns");
      if (reading.confidence < 65) review.push("Subject text was unclear");
      if (/\bB[12]\b|\(B[12]\)|\b[A-Z]{2,}\s*[- ]\s*[AB]\b/i.test(name)) review.push("Batch-specific class; check your batch");
      entries.push({ weekday: row.weekday!, start: covered[0].start, end: covered.at(-1)!.end, name,
        ...(covered.length > 1 ? { spanPeriods: covered.length } : {}),
        ...(covered.some((column) => column.inferred) ? { timeOptions: detectedTimes } : {}),
        ...(review.length ? { review: review.join(" · ") } : {}) });
    }
  }
  if (!entries.length) return null;
  return makeTimetable(entries, "", [...new Set(notes)]);
}

async function extractWeekdayColumns(raster: Raster, readCell: ReadCell): Promise<ImportedTimetable | null> {
  const edges = horizontalEdges(raster);
  if (edges.length < 4) return null;
  for (let headerIndex = 0; headerIndex < edges.length - 3; headerIndex++) {
    const headerTop = edges[headerIndex], headerBottom = edges[headerIndex + 1];
    if (headerBottom - headerTop < 20 || headerBottom - headerTop > 150) continue;
    const bodyBottom = edges[Math.min(edges.length - 1, headerIndex + 5)];
    const borders = paleVerticalLines(raster, headerBottom, bodyBottom);
    if (borders.length < 4) continue;
    const headingCells: { weekday: number | null; left: number; right: number }[] = [];
    for (let index = 1; index < borders.length - 1; index++) {
      const crop = cropBetween(borders[index], borders[index + 1], headerTop, headerBottom);
      const reading = crop ? await readCell(crop) : { text: "", confidence: 0 };
      headingCells.push({ weekday: parseWeekday(reading.text), left: borders[index], right: borders[index + 1] });
    }
    const anchors = headingCells.map((cell, index) => cell.weekday === null ? null : index).filter((index): index is number => index !== null);
    if (!anchors.length) continue;
    const firstHeading = cropBetween(borders[0], borders[1], headerTop, headerBottom);
    const firstText = firstHeading ? (await readCell(firstHeading)).text : "";
    if (anchors.length < 2 && !/\b(?:time|hour|period)\b/i.test(firstText)) continue;
    const notes: string[] = [];
    for (let index = 0; index < headingCells.length; index++) {
      if (headingCells[index].weekday !== null) continue;
      const nearest = anchors.reduce((best, candidate) => Math.abs(candidate - index) < Math.abs(best - index) ? candidate : best);
      headingCells[index].weekday = (headingCells[nearest].weekday! + index - nearest + 70) % 7;
      notes.push(`The weekday above column ${index + 2} was inferred; check its sessions.`);
    }
    const entries: { weekday: number; start: string; end: string; name: string; review?: string }[] = [];
    let previousRow: { start: string; firstEntry: number } | null = null;
    for (let rowIndex = headerIndex + 1; rowIndex < edges.length - 1; rowIndex++) {
      const top = edges[rowIndex], bottom = edges[rowIndex + 1];
      if (bottom - top < 20 || bottom - top > 150) break;
      const timeCrop = cropBetween(borders[0], borders[1], top, bottom);
      if (!timeCrop) continue;
      const timeReading = await readCell(timeCrop);
      if (/\b(?:break|lunch|recess)\b/i.test(timeReading.text)) continue;
      const range = parseTimeRange(timeReading.text);
      if (!range) {
        // A row can contain a title or footer after the grid. Keep the rows
        // already read and let the student add any missing period in review.
        continue;
      }
      if (previousRow && minutes(range.start) < minutes(previousRow.start)) {
        for (let index = previousRow.firstEntry; index < entries.length; index++) {
          entries[index].review = [entries[index].review, "Printed time appears out of sequence; check AM/PM"].filter(Boolean).join(" · ");
        }
        notes.push("A printed time appears out of sequence; check its AM/PM in the highlighted sessions.");
      }
      const firstEntry = entries.length;
      for (let index = 0; index < headingCells.length; index++) {
        const heading = headingCells[index];
        const crop = cropBetween(heading.left, heading.right, top, bottom);
        if (!crop) continue;
        const reading = await readCell(crop);
        const name = reading.text.replace(/\s+/g, " ").replace(/^[\s|.,:;]+|[\s|.,:;]+$/g, "").trim();
        if (!name || reading.confidence < 25 || /^(?:break|lunch|recess|free|off|holiday)$/i.test(name)) continue;
        const review: string[] = [];
        if (!anchors.includes(index)) review.push("Weekday inferred from nearby headings");
        if (timeReading.confidence < 65) review.push("Period time was unclear");
        if (reading.confidence < 65) review.push("Subject text was unclear");
        entries.push({ weekday: heading.weekday!, ...range, name, ...(review.length ? { review: review.join(" · ") } : {}) });
      }
      previousRow = { start: range.start, firstEntry };
    }
    if (entries.length) return makeTimetable(entries, "", notes);
  }
  return null;
}

export async function extractGridTimetable(raster: Raster, readCell: ReadCell): Promise<ImportedTimetable | null> {
  return await extractWeekdayRows(raster, readCell) ?? await extractWeekdayColumns(raster, readCell);
}
