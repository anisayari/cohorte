type Line = { top: number; bottom: number };

// Use non-overlapping canvas slices. Move a cut to the top of a line when
// possible, but keep progressing even for an element taller than one page.
export function pageSlices(height: number, limit: number, lines: Line[]) {
  if (!Number.isFinite(height) || !Number.isFinite(limit) || limit < 1) {
    throw new Error('Invalid PDF page size');
  }
  const slices: { top: number; height: number }[] = [];
  let top = 0;
  let index = 0;
  while (top < height) {
    let end = Math.min(height, top + Math.floor(limit));
    if (end < height) {
      while (index < lines.length && lines[index].bottom <= end) index++;
      const crossing = lines[index];
      if (crossing && crossing.top < end && Math.floor(crossing.top) > top) {
        end = Math.floor(crossing.top);
      }
    }
    slices.push({ top, height: end - top });
    top = end;
  }
  return slices;
}

function textLines(page: HTMLElement): Line[] {
  const offset = page.getBoundingClientRect().top;
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const lines: Line[] = [];
  while (walker.nextNode()) {
    range.selectNodeContents(walker.currentNode);
    for (const rect of range.getClientRects()) {
      lines.push({ top: rect.top - offset, bottom: rect.bottom - offset });
    }
  }
  return lines.sort((a, b) => a.top - b.top);
}

export async function renderPdfPages(
  editor: HTMLElement,
  pageRatio: number,
  draw: (page: HTMLElement, top: number, height: number) => Promise<void>,
) {
  // Snapshot once. Edits during an asynchronous export belong to the next PDF.
  const snapshot = editor.cloneNode(true) as HTMLElement;
  const page = editor.cloneNode(false) as HTMLElement;
  page.removeAttribute('contenteditable');
  page.removeAttribute('role');
  page.inert = true;
  const style = getComputedStyle(editor);
  const width = editor.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  Object.assign(page.style, {
    position: 'fixed', top: '0', left: '-100000px', width: Math.max(640, width) + 'px',
    padding: '0', minHeight: '0', height: 'auto',
  });

  // cloneContents keeps the surrounding styles even for nested page breaks.
  const range = document.createRange();
  range.setStart(snapshot, 0);
  const breaks = snapshot.querySelectorAll('hr[data-page-break]');
  // html2canvas measures baselines using a 1px inline image in the live
  // document. Tailwind's block display moves the probe below the text.
  const metrics = document.createElement('style');
  metrics.textContent = 'body > div > img[width="1"][height="1"][src^="data:image/gif"] { display: inline; }';
  document.head.append(metrics);
  document.body.append(page);
  try {
    for (const separator of [...breaks, null]) {
      if (separator) range.setEndBefore(separator);
      else range.setEnd(snapshot, snapshot.childNodes.length);
      page.replaceChildren(range.cloneContents());
      if (separator) range.setStartAfter(separator);
      await document.fonts.ready;
      const limit = page.clientWidth * pageRatio;
      // Preserve intentionally blank pages, including the final one.
      const slices = pageSlices(Math.max(1, page.scrollHeight), limit, textLines(page));
      for (const slice of slices) await draw(page, slice.top, slice.height);
    }
  } finally {
    page.remove();
    metrics.remove();
  }
}
