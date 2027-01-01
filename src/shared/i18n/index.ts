export const messages={
  'zh-CN':{
    explorer:'资源管理器',terminal:'终端',problems:'问题',chat:'对话',agent:'Agent 模式',ide:'IDE 模式',
    native:'在 DSH 原生视图中打开',save:'保存',approval:'需要审批',searchWorkspace:'搜索整个工作区',
    theme:'主题',language:'语言',system:'跟随系统',light:'浅色',dark:'深色',
    newFile:'新建文件',rename:'重命名',delete:'删除',undo:'撤销',redo:'重做',wrap:'自动换行',diff:'差异对比',
    localDrafts:'本地草稿',restoreDraft:'恢复草稿',filterDirectory:'筛选当前目录',selectFile:'选择工作区文件',
    searching:'正在搜索工作区文件和文件夹名称…',noMatches:'没有匹配的文件或文件夹名称。'
  },
  en:{
    explorer:'Explorer',terminal:'Terminal',problems:'Problems',chat:'Chat',agent:'Agent mode',ide:'IDE mode',
    native:'Open in native DSH view',save:'Save',approval:'Approval required',searchWorkspace:'Search workspace',
    theme:'Theme',language:'Language',system:'System',light:'Light',dark:'Dark',
    newFile:'New file',rename:'Rename',delete:'Delete',undo:'Undo',redo:'Redo',wrap:'Wrap lines',diff:'Diff',
    localDrafts:'Local drafts',restoreDraft:'Restore draft',filterDirectory:'Filter current directory',selectFile:'Select a workspace file',
    searching:'Searching workspace file and folder names…',noMatches:'No matching file or folder names.'
  }
} as const;
export type Locale=keyof typeof messages;
export type MessageKey=keyof typeof messages.en;
export function translate(locale:Locale,key:MessageKey):string{return messages[locale][key];}
