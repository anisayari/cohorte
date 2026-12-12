'use client';

import { forwardRef, useEffect, useCallback } from 'react';
import AddPageButton from './AddPageButton';

interface EditorDocumentProps {
  content: string;
  onContentChange: (content: string) => void;
}

const EditorDocument = forwardRef<HTMLDivElement, EditorDocumentProps>(
  ({ content, onContentChange }, ref) => {
    const handleInput = useCallback((e: React.FormEvent<HTMLDivElement>) => {
      const target = e.currentTarget;
      onContentChange(target.innerHTML);
    }, [onContentChange]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      // Handle Tab key
      if (e.key === 'Tab') {
        e.preventDefault();
        document.execCommand('insertHTML', false, '&nbsp;&nbsp;&nbsp;&nbsp;');
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      const text = e.clipboardData.getData('text/plain');
      document.execCommand('insertText', false, text);
    };

    useEffect(() => {
      // Also clear the DOM when opening a blank script. Avoid touching a
      // matching DOM during typing, so the active selection stays in place.
      if (ref && 'current' in ref && ref.current && ref.current.innerHTML !== content) {
        ref.current.innerHTML = content;
        // The comments rail needs the new anchors, not the pre-render DOM.
        window.dispatchEvent(new Event('threadsUpdated'));
      }
    }, [content, ref]);

    const handleAddPage = () => {
      if (!ref || !('current' in ref) || !ref.current) return;
      const editor = ref.current;
      // Keep every page inside the same editable document. Serialising only
      // the last edited element used to replace earlier pages on autosave.
      const separator = document.createElement('hr');
      separator.setAttribute('data-page-break', 'true');
      separator.contentEditable = 'false';
      const next = document.createElement('div');
      next.append(document.createElement('br'));
      editor.append(separator, next);
      onContentChange(editor.innerHTML);
      editor.focus();
      window.getSelection()?.collapse(next, 0);
      next.scrollIntoView({ block: 'center' });
    };

    return (
      <div className="flex flex-col items-center pt-8 pb-32 px-4">
          <div className="w-full max-w-4xl mb-4">
            <div className="bg-white shadow-lg rounded-sm" style={{ minHeight: '1056px' }}>
              <div
                ref={ref}
                role="textbox"
                aria-multiline="true"
                aria-label="Script"
                contentEditable
                suppressContentEditableWarning
                className="outline-none p-5 sm:p-12 xl:p-24 min-h-full"
                style={{
                  fontFamily: 'Arial, sans-serif',
                  fontSize: '16px',
                  lineHeight: '1.5',
                  color: '#202124',
                  wordWrap: 'break-word',
                  overflowWrap: 'break-word'
                }}
                onInput={handleInput}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                data-placeholder="Start typing..."
              />
            </div>
          </div>
        <AddPageButton onAddPage={handleAddPage} />
        
        <style jsx>{`
          :global(.analysis-chunk) {
            box-decoration-break: clone;
            -webkit-box-decoration-break: clone;
            padding: 0 2px;
            border-radius: 3px;
          }
          :global(.line-annotated) {
            position: relative;
            box-decoration-break: clone;
            -webkit-box-decoration-break: clone;
            border-radius: 3px;
            transition: background-color .12s ease, box-shadow .12s ease;
          }
          /* Highlight only when focused via the rail */
          :global(.line-annotated.focused) {
            background: #fff59d; /* Google Docs-like yellow */
            box-shadow: inset 0 0 0 2px rgba(59,130,246,.6);
          }
          :global(.comment-highlight.focused), :global(.line-annotated.focused) {
            box-shadow: inset 0 0 0 2px #3b82f6;
            transition: box-shadow .2s ease;
          }
          /* tooltip styles removed (rail-only comments) */
          [contenteditable]:empty:before {
            content: attr(data-placeholder);
            color: #999;
            pointer-events: none;
            display: block;
          }
          
          [contenteditable] {
            caret-color: #1a73e8;
          }
          
          [contenteditable]:focus {
            outline: none;
          }
          
          :global(hr[data-page-break]) {
            margin: 3rem 0;
            border-top: 2px dashed #cbd5e1;
            break-after: page;
          }

          @media print {
            :global(hr[data-page-break]) {
              margin: 0;
              border: 0;
            }
            .bg-gray-100 {
              background: white !important;
            }
            
            div[contenteditable] {
              padding: 0 !important;
            }
            
            .shadow-lg {
              box-shadow: none !important;
            }
          }
        `}</style>
      </div>
    );
  }
);

EditorDocument.displayName = 'EditorDocument';

export default EditorDocument;
