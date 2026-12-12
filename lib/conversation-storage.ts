export interface Message {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  draft?: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: string;
  updatedAt: string;
}

export interface Persona {
  id?: string;
  first_name: string;
  last_name: string;
  age: number;
  city: string;
  profession: string;
  values?: string[];
  mini_description?: string;
}

export type Population = { id: string; seed: string; createdAt: number; personas: Persona[] };

export function isPersonaList(value: unknown): value is Persona[] {
  return Array.isArray(value) && value.every(profile =>
    profile && typeof profile === 'object' &&
    ['first_name', 'last_name', 'city', 'profession'].every(field => typeof profile[field] === 'string') &&
    Number.isFinite(profile.age) &&
    ['id', 'gender', 'country', 'mini_description', 'income_level', 'education_level',
      'marital_status', 'lifestyle', 'bio'].every(field => !(field in profile) || typeof profile[field] === 'string') &&
    (!('values' in profile) || (Array.isArray(profile.values) &&
      profile.values.every((item: unknown) => typeof item === 'string')))
  );
}

export function readPopulations(): Population[] {
  const raw = localStorage.getItem('cohorte_populations_v1');
  const saved: unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(saved) || !saved.every(item =>
    item && typeof item.id === 'string' && typeof item.seed === 'string' &&
    Number.isFinite(item.createdAt) && isPersonaList(item.personas)
  )) throw new Error('Invalid saved populations');
  return saved;
}

export class ConversationStorage {
  private static STORAGE_KEY = 'cohorte_conversations';
  private static ACTIVE_KEY = 'cohorte_active_script';

  private static read(forWrite: boolean): Conversation[] {
    try {
      const raw = localStorage.getItem(this.STORAGE_KEY);
      const parsed: unknown = raw === null ? [] : JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('Invalid script history');
      const valid = parsed.filter((item): item is Conversation =>
        item && typeof item.id === 'string' && typeof item.title === 'string' &&
        Array.isArray(item.messages) &&
        item.messages.every((message: Message) =>
          message && typeof message.content === 'string' &&
          (message.role === 'user' || message.role === 'assistant')
        )
      );
      // A damaged record must not cause the next autosave to erase it.
      if (forWrite && valid.length !== parsed.length) throw new Error('Incomplete script history');
      return valid;
    } catch (error) {
      if (forWrite) throw error;
      return [];
    }
  }

  private static write(conversations: Conversation[]): void {
    localStorage.setItem(this.STORAGE_KEY, JSON.stringify(conversations));
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('conversationsUpdated'));
  }

  static getAllConversations(): Conversation[] {
    return this.read(false).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  static getConversation(id: string): Conversation | null {
    return this.read(false).find(c => c.id === id) || null;
  }

  static rememberOpenScript(id: string): void {
    // Each tab remembers its own selection. Saving a script stays possible
    // even when the browser denies session storage.
    try {
      sessionStorage.setItem(this.ACTIVE_KEY, id);
    } catch {}
  }

  static getOpenScript(): Conversation | null {
    const scripts = this.getAllConversations();
    try {
      const active = sessionStorage.getItem(this.ACTIVE_KEY);
      return scripts.find(script => script.id === active) ?? scripts[0] ?? null;
    } catch {
      return scripts[0] ?? null;
    }
  }

  static saveConversation(conversation: Conversation): void {
    const conversations = this.read(true);
    const index = conversations.findIndex(c => c.id === conversation.id);
    if (index !== -1) conversations[index] = conversation;
    else conversations.push(conversation);
    this.write(conversations);
  }

  static deleteConversation(id: string): void {
    this.deleteConversations(new Set([id]));
  }

  static deleteConversations(ids: ReadonlySet<string>, replacement?: Conversation): void {
    const remaining = this.read(true).filter(c => !ids.has(c.id));
    if (replacement) remaining.push(replacement);
    this.write(remaining);
  }

  static saveDraft(id: string, content: string, firstLine: string, expected?: string | null): boolean {
    const conversations = this.read(true);
    const conversation = conversations.find(c => c.id === id);
    if (!conversation) return false;

    const previous = conversation.messages.at(-1);
    const stored = previous?.role === 'assistant' ? previous.content : null;
    if (stored === content) return true;
    // Do not overwrite another tab's saved edit with an older autosave.
    if (expected !== undefined && stored !== expected) return false;

    this.setDraft(conversation, content, firstLine);
    this.write(conversations);
    return true;
  }

  static saveCopy(content: string, firstLine: string): Conversation {
    const copy = this.createNewConversation();
    this.setDraft(copy, content, firstLine);
    this.saveConversation(copy);
    return copy;
  }

  private static setDraft(conversation: Conversation, content: string, firstLine: string): void {
    const { messages } = conversation;
    const previous = messages.at(-1);
    const timestamp = new Date().toISOString();
    const draft: Message = { role: 'assistant', content, timestamp, draft: true };
    if (previous?.role === 'assistant' && previous.draft) messages[messages.length - 1] = draft;
    else messages.push(draft);
    conversation.updatedAt = timestamp;
    if (conversation.title === 'New script' && firstLine.trim()) {
      conversation.title = firstLine.trim().slice(0, 50);
    }
  }

  static createNewConversation(): Conversation {
    return {
      id: `conv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      title: 'New script',
      messages: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  static updateConversationTitle(id: string, title: string): void {
    const conversations = this.read(true);
    const conversation = conversations.find(c => c.id === id);
    if (!conversation) throw new Error('Script no longer available');
    conversation.title = title;
    conversation.updatedAt = new Date().toISOString();
    this.write(conversations);
  }

  static addMessage(conversationId: string, message: Message): void {
    const conversation = this.getConversation(conversationId);
    if (conversation) {
      conversation.messages.push(message);
      conversation.updatedAt = new Date().toISOString();
      this.saveConversation(conversation);
    }
  }
}
