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

export class ConversationStorage {
  private static STORAGE_KEY = 'cohorte_conversations';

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

  static saveConversation(conversation: Conversation): void {
    const conversations = this.read(true);
    const index = conversations.findIndex(c => c.id === conversation.id);
    if (index !== -1) conversations[index] = conversation;
    else conversations.push(conversation);
    this.write(conversations);
  }

  static deleteConversation(id: string): void {
    const conversations = this.read(true);
    this.write(conversations.filter(c => c.id !== id));
  }

  static saveDraft(id: string, content: string, firstLine: string): void {
    const conversations = this.read(true);
    const conversation = conversations.find(c => c.id === id);
    if (!conversation) return; // A deleted script must never be recreated by a pending timer.

    const { messages } = conversation;
    const previous = messages[messages.length - 1];
    if (previous?.role === 'assistant' && previous.content === content) return;

    const timestamp = new Date().toISOString();
    const draft: Message = { role: 'assistant', content, timestamp, draft: true };
    if (previous?.draft) messages[messages.length - 1] = draft;
    else messages.push(draft);
    conversation.updatedAt = timestamp;
    if (conversation.title === 'New script' && firstLine.trim()) {
      conversation.title = firstLine.trim().slice(0, 50);
    }
    this.write(conversations);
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
    const conversation = this.getConversation(id);
    if (conversation) {
      conversation.title = title;
      conversation.updatedAt = new Date().toISOString();
      this.saveConversation(conversation);
    }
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
