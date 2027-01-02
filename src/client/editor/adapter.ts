import type { Extension } from '@codemirror/state';
import {collectSyntaxDiagnostics} from './diagnostics.js';

export interface EditorAdapter {
  getValue(): string;
  setValue(value: string): void;
  setEditable(editable: boolean): void;
  setLineWrapping(enabled: boolean): void;
  focus(): void;
  selectLine(line: number): void;
  selectPosition(line:number,column:number):void;
  getCursorPosition(): { line: number; character: number };
  getSyntaxDiagnostics(): Array<{line:number;column:number;message:string}>;
  undo(): void;
  redo(): void;
  destroy(): void;
}

async function languageExtension(path: string): Promise<Extension | undefined> {
  const extension = path.split('.').pop()?.toLowerCase();
  try {
    switch (extension) {
      case 'js':
      case 'mjs':
      case 'cjs':
        return (await import('@codemirror/lang-javascript')).javascript();
      case 'jsx':
        return (await import('@codemirror/lang-javascript')).javascript({ jsx: true });
      case 'ts':
        return (await import('@codemirror/lang-javascript')).javascript({ typescript: true });
      case 'tsx':
        return (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true });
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
      case 'java':
        return (await import('@codemirror/lang-java')).java();
      case 'go':
        return (await import('@codemirror/lang-go')).go();
      case 'rs':
        return (await import('@codemirror/lang-rust')).rust();
      case 'php':
        return (await import('@codemirror/lang-php')).php();
      case 'sql':
        return (await import('@codemirror/lang-sql')).sql();
      case 'yaml':
      case 'yml':
        return (await import('@codemirror/lang-yaml')).yaml();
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
): Promise<EditorAdapter> {
  const [{ EditorView, basicSetup }, { EditorState, Compartment }, { undo, redo }] = await Promise.all([
    import('codemirror'),
    import('@codemirror/state'),
    import('@codemirror/commands'),
  ]);
  const language = await languageExtension(path);
  const editableSlot = new Compartment();
  const extensions: Extension[] = [
    basicSetup,
    editableSlot.of(EditorView.editable.of(editable)),
    EditorView.updateListener.of(update => {
      if (update.docChanged) onChange(update.state.doc.toString());
    }),
  ];
  if (language) extensions.push(language);
  const view = new EditorView({
    state: EditorState.create({ doc: value, extensions }),
    parent: container,
  });

  return {
    getValue: () => view.state.doc.toString(),
    setValue: next => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } }),
    setEditable: enabled => view.dispatch({ effects: editableSlot.reconfigure(EditorView.editable.of(enabled)) }),
    setLineWrapping: enabled => container.classList.toggle('dsh-wb-code-editor-wrap', enabled),
    focus: () => view.focus(),
    getCursorPosition: () => { const head=view.state.selection.main.head;const line=view.state.doc.lineAt(head);return {line:line.number-1,character:head-line.from}; },
    getSyntaxDiagnostics: () => collectSyntaxDiagnostics(view.state),
    selectLine: line => { const number=Math.max(1,Math.min(view.state.doc.lines,Math.floor(line)));const position=view.state.doc.line(number).from;view.dispatch({selection:{anchor:position},scrollIntoView:true}); },
    selectPosition: (line,column) => { const number=Math.max(1,Math.min(view.state.doc.lines,Math.floor(line)));const target=view.state.doc.line(number);const position=Math.max(target.from,Math.min(target.to,target.from+Math.max(0,Math.floor(column)-1)));view.dispatch({selection:{anchor:position},scrollIntoView:true}); },
    undo: () => { void undo(view); },
    redo: () => { void redo(view); },
    destroy: () => view.destroy(),
  };
}

