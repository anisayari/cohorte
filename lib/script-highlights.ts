type HighlightRange = {
  node: number;
  start: number;
  end: number;
  threadId: string;
};

// innerText includes visual breaks from blocks, lists and pages. Text nodes
// retain the original whitespace instead. Match the visible characters in
// order, so repeated lines and text split across inline styles stay distinct.
export function matchHighlights(
  text: string,
  nodes: string[],
  threadByLine: ReadonlyMap<number, string>,
): HighlightRange[] {
  const ranges: HighlightRange[] = [];
  let cursor = 0;
  let line = 1;
  for (const [node, value] of nodes.entries()) {
    for (let offset = 0; offset < value.length; offset++) {
      if (/\s/.test(value[offset])) continue;
      while (cursor < text.length && /\s/.test(text[cursor])) {
        if (text[cursor] === '\n') line++;
        cursor++;
      }
      // A stale or transformed document must never receive misplaced comments.
      if (text[cursor++] !== value[offset]) return [];
      const threadId = threadByLine.get(line);
      if (!threadId) continue;
      const previous = ranges[ranges.length - 1];
      if (previous?.node === node && previous.threadId === threadId) {
        previous.end = offset + 1;
      } else {
        ranges.push({ node, start: offset, end: offset + 1, threadId });
      }
    }
  }
  return text.slice(cursor).trim() ? [] : ranges;
}

export function withoutHighlights(editor: HTMLElement): HTMLElement {
  const copy = editor.cloneNode(true) as HTMLElement;
  for (const span of copy.querySelectorAll('span.line-annotated[data-thread-id]')) {
    span.replaceWith(...span.childNodes);
  }
  return copy;
}

export function highlightScript(editor: HTMLElement, text: string, threadByLine: ReadonlyMap<number, string>) {
  const copy = withoutHighlights(editor);
  const walker = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  const ranges = matchHighlights(text, nodes.map(node => node.data), threadByLine);
  // Wrap from the end so earlier offsets in the same text node stay valid.
  for (const {node, start, end, threadId} of ranges.reverse()) {
    const source = nodes[node];
    source.splitText(end);
    const fragment = source.splitText(start);
    const span = document.createElement('span');
    span.className = 'line-annotated';
    span.dataset.threadId = threadId;
    fragment.replaceWith(span);
    span.append(fragment);
  }
  return { html: copy.innerHTML, highlighted: ranges.length > 0 };
}
