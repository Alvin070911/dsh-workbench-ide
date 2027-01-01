import type { Extension, EditorState } from '@codemirror/state';
import {ensureSyntaxTree,syntaxTree} from '@codemirror/language';

export interface EditorAdapter {
  getValue(): string;
  setValue(value: string): void;
  setEditable(editable: boolean): void;
  setLineWrapping(enabled: boolean): void;
  focus(): void;
  selectLine(line: number): void;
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
    undo: () => { void undo(view); },
    redo: () => { void redo(view); },
    destroy: () => view.destroy(),
  };
}

/** Collect parser error nodes from the active CodeMirror language mode. These are syntax diagnostics, not type checking. */
export function collectSyntaxDiagnostics(state:EditorState):Array<{line:number;column:number;message:string}>{
 const tree=ensureSyntaxTree(state,state.doc.length,1000)??syntaxTree(state);
 const diagnostics:Array<{line:number;column:number;message:string}>=[];
 tree.iterate({enter(node){if(node.type.isError){const line=state.doc.lineAt(node.from);diagnostics.push({line:line.number,column:node.from-line.from+1,message:'Syntax error'});}}});
 return diagnostics;
}
