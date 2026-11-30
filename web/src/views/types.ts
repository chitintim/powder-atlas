import type { Session, Store } from '../state';

export interface ViewContext {
  store: Store;
  session: Session;
  /** Update the address bar without re-rendering (used for day and region changes). */
  replaceHash(hash: string): void;
  /** Clock for data-age notices; tests replace it. */
  now?: () => number;
}

export interface View {
  el: HTMLElement;
  /** Document title for this view. */
  title: string;
  /** Resolves when async content has been drawn (used by tests). */
  ready?: Promise<void>;
  /** Called when the view is removed. */
  destroy?: () => void;
}
