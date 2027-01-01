import type {EditorState} from '@codemirror/state';
import {ensureSyntaxTree,syntaxTree} from '@codemirror/language';

/** Collect parser error nodes from the active CodeMirror language mode; this is syntax-only, not type checking. */
export function collectSyntaxDiagnostics(state:EditorState):Array<{line:number;column:number;message:string}>{
 const tree=ensureSyntaxTree(state,state.doc.length,1000)??syntaxTree(state);
 const diagnostics:Array<{line:number;column:number;message:string}>=[];
 tree.iterate({enter(node){if(node.type.isError){const line=state.doc.lineAt(node.from);diagnostics.push({line:line.number,column:node.from-line.from+1,message:'Syntax error'});}}});
 return diagnostics;
}
