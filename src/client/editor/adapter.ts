import type { EditorView as EditorViewType } from '@codemirror/view';

export interface EditorAdapter {
  mount(container: HTMLElement, value: string, onChange: (value: string) => void): {
    getValue(): string;
    setValue(value: string): void;
    setEditable(editable: boolean): void;
    setLineWrapping(enabled: boolean): void;
    focus(): void;
    undo(): void;
    redo(): void;
    destroy(): void;
  };
}

export interface MountedEditor {
  getValue(): string;
  setValue(value: string): void;
  setEditable(editable: boolean): void;
  setLineWrapping(enabled: boolean): void;
  focus(): void;
  undo(): void;
  redo(): void;
  destroy(): void;
}

async function languageExtension(path: string): Promise<unknown | undefined> {
  const extension = path.split('.').pop()?.toLowerCase();
  try {
    switch (extension) {
      case 'js':
      case 'jsx':
        return (await import('@codemirror/lang-javascript')).javascript();
      case 'ts':
      case 'tsx':
      case 'mjs':
      case 'cjs':
        return (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: extension === 'tsx' || extension === 'jsx' });
      case 'json':
      case 'jsonc':
        return (await import('@codemirror/lang-json')).json();
      case 'html':
      case 'htm':
      case 'xml':
        return (await import('@codemirror/lang-html')).html();
      case 'css':
        return (await import('@codemirror/lang-css')).css();
      case 'md':
      case 'markdown':
        return (await import('@codemirror/lang-markdown')).markdown();
      case 'py':
        return (await import('@codemirror/lang-python')).python();
      default:
        return undefined;
    }
  } catch {
    // An optional language package should never prevent the editor itself mounting.
    return undefined;
  }
}

/** Create a real CodeMirror 6 view; callers keep it read-only until Host approval. */
export async function createEditor(
  container: HTMLElement,
  value: string,
  onChange: (value: string) => void,
  path = '',
  editable = false,
): Promise<MountedEditor> {
  const [{ EditorView, basicSetup }, { EditorState, Compartment }, { undo, redo }] = await Promise.all([
    import('codemirror'),
    import('@codemirror/state'),
    import('@codemirror/commands'),
  ]);
  const [{ lineWrapping }] = await Promise.all([import('@codemirror/view')]);
  const language = await languageExtension(path);
  const editableSlot = new Compartment();
  const wrappingSlot = new Compartment();
  const extensions = [
    basicSetup,
    editableSlot.of(EditorView.editable.of(editable)),
    wrappingSlot.of([]),
    EditorView.updateListener.of(update => {
      if (update.docChanged) onChange(update.state.doc.toString());
    }),
  ];
  if (language) extensions.push(language as typeof extensions[number]);
  const view = new EditorView({
    state: EditorState.create({ doc: value, extensions }),
    parent: container,
  }) as EditorViewType;

  return {
    getValue: () => view.state.doc.toString(),
    setValue: next => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } }),
    setEditable: enabled => view.dispatch({ effects: editableSlot.reconfigure(EditorView.editable.of(enabled)) }),
    setLineWrapping: enabled => view.dispatch({ effects: wrappingSlot.reconfigure(enabled ? lineWrapping : []) }),
    focus: () => view.focus(),
    undo: () => { void undo(view); },
    redo: () => { void redo(view); },
    destroy: () => view.destroy(),
  };
}
