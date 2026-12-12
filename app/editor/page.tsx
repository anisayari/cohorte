'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import EditorToolbar from '@/components/EditorToolbar';
import EditorDocument from '@/components/EditorDocument';
import PersonaModal from '@/components/PersonaModal';
import ConversationSidebar from '@/components/ConversationSidebar';
import PersonaSidebar from '@/components/PersonaSidebar';
import FloatingActions from '@/components/FloatingActions';
// CommentSystem removed: rail-only AI comments
import CommentsRail from '@/components/CommentsRail';
import SelectionPopup from '@/components/SelectionPopup';
import PersonaCommentModal from '@/components/PersonaCommentModal';
import { ConversationStorage, Conversation } from '@/lib/conversation-storage';
import { CommentStorage, type CommentThread } from '@/lib/comment-storage';
import { ScriptAnalysis, personaFeedback, type AnalysisResponse, type PersonaAnalysis } from '@/lib/script-analysis';
import { highlightScript, withoutHighlights } from '@/lib/script-highlights';
import { renderPdfPages } from '@/lib/pdf-pages';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';

export default function EditorPage() {
  const [content, setContent] = useState<string>('');
  interface Persona {
    id?: string;
    first_name: string;
    last_name: string;
    age: number;
    city: string;
    profession: string;
    values?: string[];
    mini_description?: string;
  }
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis] = useState(() => new ScriptAnalysis());
  const [hasHighlights, setHasHighlights] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [genRunning, setGenRunning] = useState(false);
  const [genProgress, setGenProgress] = useState(0);
  const [genList, setGenList] = useState<Persona[]>([]);
  const [insights, setInsights] = useState<PersonaAnalysis[]>([]);
  const totalToGenerate = 5;
  const [savedPops, setSavedPops] = useState<{ id: string; seed: string; createdAt: number; personas: Persona[] }[]>([]);
  const [selectedPopId, setSelectedPopId] = useState<string>('');
  const [commentModalOpen, setCommentModalOpen] = useState(false);
  const [commentModalText, setCommentModalText] = useState<string>('');
  const [isBold, setIsBold] = useState(false);
  const [isItalic, setIsItalic] = useState(false);
  const [isUnderline, setIsUnderline] = useState(false);
  const [fontSize, setFontSize] = useState('16');
  const [fontFamily, setFontFamily] = useState('Arial');
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right' | 'justify'>('left');
  const editorRef = useRef<HTMLDivElement>(null);
  
  const lastSavedState = useRef<string | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [personaSidebarOpen, setPersonaSidebarOpen] = useState(true);
  const [currentConversation, setCurrentConversation] = useState<Conversation | null>(null);

  useEffect(() => () => analysis.cancel(), [analysis]);

  const invalidateAnalysis = useCallback(() => {
    if (!analysis.active) return;
    analysis.cancel();
    setAnalyzing(false);
  }, [analysis]);

  const handleContentChange = useCallback((html: string) => {
    invalidateAnalysis();
    setContent(html);
  }, [invalidateAnalysis]);

  // Lock background scroll when modal is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    if (modalOpen) {
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.body.style.overflow = prev;
    };
  }, [modalOpen]);

  useEffect(() => {
    const handleSelectionChange = () => {
      const selection = window.getSelection();
      if (selection && selection.toString()) {
        // Check formatting of selected text
        const range = selection.getRangeAt(0);
        const container = range.commonAncestorContainer;
        const parentElement = container.nodeType === 3 ? container.parentElement : container as HTMLElement;
        
        if (parentElement) {
          const computedStyle = window.getComputedStyle(parentElement);
          setIsBold(computedStyle.fontWeight === 'bold' || parseInt(computedStyle.fontWeight) >= 700);
          setIsItalic(computedStyle.fontStyle === 'italic');
          setIsUnderline(computedStyle.textDecoration.includes('underline'));
        }
      }
    };

    document.addEventListener('selectionchange', handleSelectionChange);
    return () => document.removeEventListener('selectionchange', handleSelectionChange);
  }, []);

  const execCommand = (command: string, value?: string) => {
    document.execCommand(command, false, value);
    editorRef.current?.focus();
  };

  const handleFormat = (format: string) => {
    switch (format) {
      case 'bold':
        execCommand('bold');
        setIsBold(!isBold);
        break;
      case 'italic':
        execCommand('italic');
        setIsItalic(!isItalic);
        break;
      case 'underline':
        execCommand('underline');
        setIsUnderline(!isUnderline);
        break;
      case 'left':
      case 'center':
      case 'right':
      case 'justify':
        execCommand('justify' + format.charAt(0).toUpperCase() + format.slice(1));
        setTextAlign(format as typeof textAlign);
        break;
      case 'orderedList':
        execCommand('insertOrderedList');
        break;
      case 'unorderedList':
        execCommand('insertUnorderedList');
        break;
      case 'indent':
        execCommand('indent');
        break;
      case 'outdent':
        execCommand('outdent');
        break;
      case 'undo':
        execCommand('undo');
        break;
      case 'redo':
        execCommand('redo');
        break;
    }
  };

  const handleFontSize = (size: string) => {
    const sizeMap: { [key: string]: string } = {
      '10': '1',
      '13': '2',
      '16': '3',
      '18': '4',
      '24': '5',
      '32': '6',
      '48': '7'
    };
    execCommand('fontSize', sizeMap[size] || '3');
    setFontSize(size);
  };

  const handleFontFamily = (family: string) => {
    execCommand('fontName', family);
    setFontFamily(family);
  };

  const handleSavePdf = async () => {
    if (!editorRef.current) return;
    
    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const width = pdf.internal.pageSize.getWidth() - 20;
      const height = pdf.internal.pageSize.getHeight() - 20;
      let firstPage = true;
      await renderPdfPages(editorRef.current, height / width, async (page, y, sliceHeight) => {
        const canvas = await html2canvas(page, {
          backgroundColor: '#ffffff', scale: 2, logging: false, useCORS: true, y, height: sliceHeight,
        });
        if (!firstPage) pdf.addPage();
        firstPage = false;
        pdf.addImage(canvas, 'PNG', 10, 10, width, canvas.height * width / canvas.width, undefined, 'FAST');
      });

      // Generate filename with timestamp
      const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
      const filename = `document_${timestamp}.pdf`;
      
      pdf.save(filename);
    } catch (error) {
      console.error('Error while generating PDF:', error);
      alert('Error while generating PDF');
    }
  };

  const handleAnalyze = async () => {
    const text = (editorRef.current?.innerText || '').trim();
    if (!text) {
      alert('Please enter text to analyze.');
      return;
    }

    const applyAnalysis = (data: AnalysisResponse) => {
      const serverLines: { line: number; start: number; end: number; text: string }[] = data.lines || [];
      const analyses = data.analyses ?? [];
      setInsights(analyses);

      type Ann = { persona: string; comment: string };
      const byLine = new Map<number, Ann[]>();
      for (const a of analyses) {
        const persona = String(a.persona_name || '');
        const anns = Array.isArray(a.annotations) ? a.annotations : [];
        for (const it of anns) {
          const l = Number(it.line) || 1;
          const ann: Ann = { persona, comment: String(it.comment || '') };
          const arr = byLine.get(l) || [];
          arr.push(ann);
          byLine.set(l, arr);
        }
      }

      // Build threads from annotations (AI-only comments)
      const docId = currentConversation?.id || 'default';
      const allThreads = CommentStorage.getAllThreads(docId);
      const byOffsetKey = new Map<string, CommentThread>();
      for (const t of allThreads) byOffsetKey.set(`${t.startOffset}-${t.endOffset}`, t);

      // Map line number to thread id
      const lineInfo = new Map<number, {start:number;end:number;text:string}>();
      serverLines.forEach((ln) => lineInfo.set(ln.line, { start: ln.start, end: ln.end, text: ln.text }));
      const threadIdByLine = new Map<number, string>();

      for (const [lineNo, anns] of byLine.entries()) {
        const info = lineInfo.get(lineNo);
        if (!info) continue;
        const key = `${info.start}-${info.end}`;
        let thread = byOffsetKey.get(key);
        if (!thread) {
          thread = CommentStorage.createThread(docId, info.start, info.end, info.text);
        }
        // Replace with AI comments for this run (ensure unique ids)
        thread.comments = anns.map((a, idx) => ({
          id: `comment_${Date.now()}_${Math.random().toString(36).slice(2)}_${idx}`,
          text: a.comment,
          author: a.persona,
          authorType: 'ai' as const,
          timestamp: new Date().toISOString(),
        }));
        thread.updatedAt = new Date().toISOString();
        CommentStorage.saveThread(thread);
        threadIdByLine.set(lineNo, thread.id);
      }

      window.dispatchEvent(new CustomEvent('threadsUpdated'));

      if (!editorRef.current) return;
      const { html, highlighted } = highlightScript(editorRef.current, text, threadIdByLine);
      setContent(html);
      setHasHighlights(highlighted);
    };

    try {
      setAnalyzing(true);
      await analysis.run(text, personas, applyAnalysis);
    } catch (e) {
      console.error(e);
      alert('Analysis failed');
    } finally {
      if (!analysis.active) setAnalyzing(false);
    }
  };

  // Load saved populations on mount
  useEffect(() => {
    try {
      const key = 'cohorte_populations_v1';
      const arr = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(arr)) setSavedPops(arr);
    } catch {}
  }, []);

  const openGenerateModal = () => {
    setModalOpen(true);
    setGenRunning(false);
    setGenList([]);
    setGenProgress(0);
  };
  const closeGenerateModal = () => {
    if (genRunning) return;
    setModalOpen(false);
  };
  const confirmGenerateModal = async (seed: string) => {
    setGenRunning(true);
    setGenList([]);
    setGenProgress(0);
    try {
      // Single request to generate the whole population
      const res = await fetch('/api/personas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: totalToGenerate, seed: seed ?? '' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'API error');
      const built: Persona[] = Array.isArray(data?.personas) ? data.personas : [];
      if (built.length === 0) throw new Error('No personas generated');
      setGenList(built);
      setGenProgress(1);
      invalidateAnalysis();
      setPersonas(built);
      // persist population
      const pop = { id: crypto.randomUUID(), seed: seed || '', createdAt: Date.now(), personas: built };
      const key = 'cohorte_populations_v1';
      const existing = JSON.parse(localStorage.getItem(key) || '[]');
      existing.unshift(pop);
      const trimmed = existing.slice(0, 20);
      localStorage.setItem(key, JSON.stringify(trimmed));
      setSavedPops(trimmed);
      setSelectedPopId(pop.id);
    } catch (e) {
      console.error(e);
      alert('Failed to generate personas');
    } finally {
      setGenRunning(false);
    }
  };

  const loadPopulation = (id: string) => {
    const pop = savedPops.find(p => p.id === id);
    if (pop) {
      invalidateAnalysis();
      setPersonas(pop.personas);
      setSelectedPopId(pop.id);
    }
  };

  const handleClearHighlights = () => {
    if (!editorRef.current) return;
    handleContentChange(withoutHighlights(editorRef.current).innerHTML);
    setHasHighlights(false);
  };

  const createNewConversation = () => {
    if (!saveCurrentState()) return;
    const newConv = ConversationStorage.createNewConversation();
    try {
      ConversationStorage.saveConversation(newConv);
      setStorageError(false);
    } catch {
      setStorageError(true);
      return;
    }
    loadConversationContent(newConv);
  };

  const loadConversationContent = useCallback((conversation: Conversation) => {
    const previous = conversation.messages[conversation.messages.length - 1];
    try {
      const state = previous?.role === 'assistant' ? JSON.parse(previous.content) : {};
      if (!state || typeof state !== 'object' || Array.isArray(state) ||
          ('content' in state && typeof state.content !== 'string') ||
          ('personas' in state && !Array.isArray(state.personas))) {
        throw new Error('Invalid script');
      }
      invalidateAnalysis();
      lastSavedState.current = JSON.stringify({
        content: state.content ?? '', personas: state.personas ?? [], hasHighlights: state.hasHighlights === true,
      });
      setCurrentConversation(conversation);
      setContent(state.content ?? '');
      setPersonas(state.personas ?? []);
      setHasHighlights(state.hasHighlights === true);
      setInsights([]);
      setSelectedPopId('');
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [invalidateAnalysis]);

  useEffect(() => {
    try {
      const [latest] = ConversationStorage.getAllConversations();
      const initial = latest ?? ConversationStorage.createNewConversation();
      if (!latest) ConversationStorage.saveConversation(initial);
      loadConversationContent(initial);
    } catch {
      setStorageError(true);
    }
  }, [loadConversationContent]);

  const handleAnalyzeSelection = async (text: string) => {
    if (!personas || personas.length === 0) {
      alert('Please generate personas first');
      return;
    }

    try {
      // Create a comment thread for the selected text
      const selection = window.getSelection();
      if (!selection || !selection.toString().trim()) return;
      
      const range = selection.getRangeAt(0);
      const startOffset = getTextOffset(editorRef.current!, range.startContainer, range.startOffset);
      const endOffset = startOffset + text.length;
      
      // Create thread
      const colors = ['#FFE082', '#FFCCBC', '#C5E1A5', '#B3E5FC', '#F8BBD0'];
      const randomColor = colors[Math.floor(Math.random() * colors.length)];
      const thread = CommentStorage.createThread(
        currentConversation?.id || 'default',
        startOffset,
        endOffset,
        text,
        randomColor
      );
      CommentStorage.saveThread(thread);
      
      // Analyze with personas
      const res = await fetch('/api/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          text: text, 
          personas: personas.slice(0, 3)
        })
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'API error');

      // Add persona comments (use most severe annotation, fallback to overall summary)
      const analyses: PersonaAnalysis[] = data.analyses ?? [];
      analyses.forEach((result, index) => {
        const persona = personas[index];
        if (!persona) return;
        CommentStorage.addComment(thread.id, {
          text: personaFeedback(result),
          author: `${persona.first_name} ${persona.last_name}`,
          authorType: 'ai',
          personaId: persona.id,
        });
      });

      // Clear selection
      selection.removeAllRanges();
    } catch (e) {
      console.error('Error during analysis:', e);
      alert('Error during analysis');
    }
  };

  const getTextOffset = (root: Node, node: Node, offset: number): number => {
    let textOffset = 0;
    let currentNode: Node | null = root;
    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT,
      null
    );

    while (currentNode = walker.nextNode()) {
      if (currentNode === node) {
        return textOffset + offset;
      }
      textOffset += (currentNode as Text).length;
    }

    return textOffset;
  };

  const handleRephraseSelection = async () => {
    // TODO: Implement rephrase functionality
    alert('Rephrase functionality coming soon!');
  };

  const handleCommentSelection = (text: string) => {
    // Open modal to select personas for commenting
    setCommentModalText(text);
    setCommentModalOpen(true);
  };

  const handlePersonaComment = async (selectedPersonaIndices: number[]) => {
    const selection = window.getSelection();
    if (!selection || !selection.toString().trim()) return;
    
    const range = selection.getRangeAt(0);
    const startOffset = getTextOffset(editorRef.current!, range.startContainer, range.startOffset);
    const endOffset = startOffset + commentModalText.length;
    
    // Create comment thread
    const colors = ['#FFE082', '#FFCCBC', '#C5E1A5', '#B3E5FC', '#F8BBD0'];
    const randomColor = colors[Math.floor(Math.random() * colors.length)];
    const thread = CommentStorage.createThread(
      currentConversation?.id || 'default',
      startOffset,
      endOffset,
      commentModalText,
      randomColor
    );
    CommentStorage.saveThread(thread);
    
    // Analyze with selected personas
    if (selectedPersonaIndices.length > 0) {
      const selectedPersonas = selectedPersonaIndices.map(i => personas[i]);
      try {
        const res = await fetch('/api/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            text: commentModalText, 
            personas: selectedPersonas
          })
        });
        
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'API error');

        // Add persona comments
        const analyses: PersonaAnalysis[] = data.analyses ?? [];
        analyses.forEach((result, index) => {
          const persona = selectedPersonas[index];
          if (!persona) return;
          CommentStorage.addComment(thread.id, {
            text: personaFeedback(result),
            author: `${persona.first_name} ${persona.last_name}`,
            authorType: 'ai',
            personaId: persona.id,
          });
        });
      } catch (e) {
        console.error('Error during persona analysis:', e);
      }
    }
    
    // Clear selection
    window.getSelection()?.removeAllRanges();
    setCommentModalOpen(false);
    setCommentModalText('');
    
    // Trigger refresh
    window.dispatchEvent(new CustomEvent('threadsUpdated'));
  };

  const saveCurrentState = useCallback(() => {
    if (!currentConversation) return true;
    try {
      const state = JSON.stringify({ content, personas, hasHighlights });
      if (state === lastSavedState.current) return true;
      const firstLine = editorRef.current?.innerText.split('\n')[0] ?? '';
      ConversationStorage.saveDraft(currentConversation.id, state, firstLine);
      lastSavedState.current = state;
      setStorageError(false);
      return true;
    } catch {
      setStorageError(true);
      return false;
    }
  }, [currentConversation, content, personas, hasHighlights]);

  // Keep the delayed write for typing, but flush before a tab closes or a
  // different document replaces the editor's contents.
  useEffect(() => {
    if (!currentConversation) return;
    const timer = window.setTimeout(saveCurrentState, 1000);
    const flush = () => { saveCurrentState(); };
    window.addEventListener('pagehide', flush);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', flush);
    };
  }, [currentConversation, saveCurrentState]);

  return (
    <div className="min-h-screen bg-gray-100">
      {storageError && (
        <div role="alert" className="fixed top-3 left-1/2 -translate-x-1/2 z-50 bg-red-50 text-red-900 p-3 rounded shadow">
          Script storage unavailable, full or damaged. Copy your text before leaving this page.
        </div>
      )}
      <ConversationSidebar
        currentConversationId={currentConversation?.id || null}
        onStorageError={() => setStorageError(true)}
        onSelectConversation={(id) => {
          if (!saveCurrentState()) return;
          const conv = ConversationStorage.getConversation(id);
          if (conv) loadConversationContent(conv);
        }}
        onNewConversation={createNewConversation}
        isOpen={sidebarOpen}
        onToggle={() => setSidebarOpen(!sidebarOpen)}
      />
      <PersonaSidebar
        personas={personas}
        isOpen={personaSidebarOpen}
        onToggle={() => setPersonaSidebarOpen(!personaSidebarOpen)}
        savedPops={savedPops}
        selectedPopId={selectedPopId}
        onLoadPopulation={loadPopulation}
        insights={insights}
        onDeletePersonas={(indices) => {
          const newPersonas = personas.filter((_, i) => !indices.includes(i));
          invalidateAnalysis();
          setPersonas(newPersonas);
          // Update localStorage if using saved population
          if (selectedPopId && typeof window !== 'undefined') {
            const key = 'cohorte_populations_v1';
            const pops = JSON.parse(localStorage.getItem(key) || '[]');
            const popIndex = pops.findIndex((p: {id: string}) => p.id === selectedPopId);
            if (popIndex !== -1) {
              if (newPersonas.length === 0) {
                // Delete the entire population if all personas are deleted
                pops.splice(popIndex, 1);
                setSelectedPopId('');
              } else {
                // Otherwise just update the personas
                pops[popIndex].personas = newPersonas;
              }
              localStorage.setItem(key, JSON.stringify(pops));
              setSavedPops(pops);
            }
          }
        }}
      />
      <div className={`transition-all duration-300 ${sidebarOpen ? 'ml-72' : 'ml-0'} ${personaSidebarOpen ? 'mr-80' : 'mr-0'}`}>
      <EditorToolbar
        isBold={isBold}
        isItalic={isItalic}
        isUnderline={isUnderline}
        fontSize={fontSize}
        fontFamily={fontFamily}
        textAlign={textAlign}
        onFormat={handleFormat}
        onFontSize={handleFontSize}
        onFontFamily={handleFontFamily}
        onSavePdf={handleSavePdf}
      />
      <EditorDocument
        ref={editorRef}
        content={content}
        onContentChange={handleContentChange}
      />
      <CommentsRail
        documentId={currentConversation?.id || 'default'}
        editorRef={editorRef}
        rightOffsetPx={personaSidebarOpen ? 336 : 16}
      />
      <SelectionPopup
        onAnalyze={handleAnalyzeSelection}
        onRephrase={handleRephraseSelection}
      />
      <FloatingActions
        onGeneratePopulation={openGenerateModal}
        onAnalyze={handleAnalyze}
        onClearHighlights={handleClearHighlights}
        generating={genRunning}
        analyzing={analyzing}
        canClear={hasHighlights}
      />
      <PersonaModal
        open={modalOpen}
        onClose={closeGenerateModal}
        onConfirm={confirmGenerateModal}
        generating={genRunning}
        progress={genProgress}
        total={totalToGenerate}
        generated={genList}
      />
      <PersonaCommentModal
        isOpen={commentModalOpen}
        onClose={() => {
          setCommentModalOpen(false);
          setCommentModalText('');
        }}
        personas={personas}
        selectedText={commentModalText}
        onConfirm={handlePersonaComment}
      />
      </div>
    </div>
  );
}
