import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { register } from 'tsx/esm/api';
register();
import { pathToFileURL } from 'node:url';

const projectRoot = resolve(import.meta.dirname, '..');
const upstreamTag = 'dsh-v0.4.0-rc.2';
const upstreamCommit = '29eacede0b60be1d4943f53ab40854d55a207ffd';
const upstreamUrl = 'https://github.com/deepseek-ai/deepseek-harness.git';
const workspace = mkdtempSync(join(projectRoot, '.typert-workspace-'));
const upstream = join(workspace, 'deepseek-harness');
const packageName = 'dsh-workbench-ide';
const packageRoot = join(workspace, 'packages', packageName);
const protocolRoot = join(workspace, 'packages', 'dsh-typert-protocol');
const sessionRoot = join(workspace, 'packages', 'dsh-session');
const linkType = process.platform === 'win32' ? 'junction' : 'dir';

function runGit(args) {
  execFileSync('git', args, { stdio: 'inherit' });
}

try {
  if (!existsSync(join(projectRoot, 'node_modules'))) {
    throw new Error('Typert generation requires installed project dependencies (node_modules).');
  }

  runGit(['clone', '--depth', '1', '--filter=blob:none', '--sparse', '--branch', upstreamTag, upstreamUrl, upstream]);
  const checkedOut = execFileSync('git', ['-C', upstream, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (checkedOut !== upstreamCommit) {
    throw new Error(`Unexpected DSH source revision: expected ${upstreamCommit}, received ${checkedOut}`);
  }
  runGit(['-C', upstream, 'sparse-checkout', 'set', 'packages/typert/generator']);
  symlinkSync(join(projectRoot, 'node_modules'), join(upstream, 'node_modules'), linkType);
  symlinkSync(join(projectRoot, 'node_modules'), join(workspace, 'node_modules'), linkType);

  mkdirSync(packageRoot, { recursive: true });
  cpSync(join(projectRoot, 'src'), join(packageRoot, 'src'), { recursive: true });
  const manifest = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'));
  manifest.exports = {
    '.': { types: './src/index.ts', default: './src/index.ts' },
    './types': { types: './src/host/types.ts', default: './src/host/types.ts' },
    './typert': { types: './lib/typert.host.d.ts', default: './lib/typert.host.js' },
    './remote': { types: './lib/typert.remote-client.d.ts', default: './lib/typert.remote-client.js' },
  };
  manifest.files = [
    'lib/typert.host.js',
    'lib/typert.host.d.ts',
    'lib/typert.remote-client.js',
    'lib/typert.remote-client.d.ts',
    'lib/typert.remote-client.d.ts.map',
  ];
  writeFileSync(join(packageRoot, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');

  mkdirSync(join(protocolRoot, 'src'), { recursive: true });
  writeFileSync(join(protocolRoot, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-typert-protocol',
    type: 'module',
    exports: { '.': { types: './src/index.ts', default: './src/index.ts' } },
  }, null, 2) + '\n');

  // Compile-time identity shim only. Runtime Host and Client bundles import the real,
  // version-pinned DSH protocol package. The generator currently recognizes protocol
  // metadata from workspace packages or ambient declarations, not npm-installed types.
  writeFileSync(join(protocolRoot, 'src', 'index.ts'), `
import { Service, type Context } from '@deepseek-ai/cordis';

export abstract class TypertRemoteService<out T = never> extends Service<T> {
  protected constructor(ctx: Context, key: string, _options?: { namespace?: string }) {
    super(ctx, key);
  }
}

export interface TypertLookup<Host, Wire> {
  readonly __host?: Host;
  readonly __wire?: Wire;
}
export interface TypertContext<Wire> { readonly __wire?: Wire }
export interface TypertLookupMap {}
export interface TypertContextMap {}

type RemoteDecorator = <This extends object, Args extends unknown[], Result>(
  method: (this: This, ...args: Args) => Result,
  context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => Result>,
) => void;

export declare function Remote<This extends object, Args extends unknown[], Result>(
  method: (this: This, ...args: Args) => Result,
  context: ClassMethodDecoratorContext<This, (this: This, ...args: Args) => Result>,
): void;
export declare function Remote(exportName: string): RemoteDecorator;
`);

  mkdirSync(join(sessionRoot, 'src'), { recursive: true });
  writeFileSync(join(sessionRoot, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-session',
    type: 'module',
    exports: { '.': { types: './src/index.ts', default: './src/index.ts' }, './types': { types: './src/types.ts', default: './src/types.ts' } },
  }, null, 2) + '\n');
  // Compile-time lookup projection only. The runtime package remains DSH's real
  // dsh-session module; this workspace registration lets Typert resolve the
  // Session -> SessionId lookup without treating an npm dependency as a package
  // in its analyzed workspace.
  writeFileSync(join(sessionRoot, 'src', 'types.ts'), 'export type SessionId = string;\n');
  writeFileSync(join(sessionRoot, 'src', 'index.ts'), `
import type { TypertLookup } from '@deepseek-ai/dsh-typert-protocol';
import type { SessionId } from './types.ts';
export type { SessionId } from './types.ts';
export interface Session { readonly id: SessionId }
declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertLookupMap {
    session: TypertLookup<Session, SessionId>;
  }
}
`);
  const compilerOptions = {
    target: 'ES2024',
    module: 'NodeNext',
    moduleResolution: 'NodeNext',
    strict: true,
    noImplicitOverride: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    verbatimModuleSyntax: true,
    skipLibCheck: true,
    experimentalDecorators: false,
    lib: ['ES2024', 'DOM', 'DOM.Iterable'],
    types: ['node'],
  };
  writeFileSync(join(packageRoot, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { ...compilerOptions, composite: true, noEmit: true },
    include: ['src/**/*.ts'],
    exclude: ['src/client/**'],
  }, null, 2) + '\n');
  writeFileSync(join(protocolRoot, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { ...compilerOptions, composite: true, noEmit: true },
    include: ['src/**/*.ts'],
  }, null, 2) + '\n');
  writeFileSync(join(sessionRoot, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { ...compilerOptions, composite: true, noEmit: true },
    include: ['src/**/*.ts'],
  }, null, 2) + '\n');
  writeFileSync(join(workspace, 'tsconfig.host.json'), JSON.stringify({
    compilerOptions: {
      ...compilerOptions,
      baseUrl: '.',
      paths: {
        '@deepseek-ai/dsh-typert-protocol': ['packages/dsh-typert-protocol/src/index.ts'],
        '@deepseek-ai/dsh-session': ['packages/dsh-session/src/index.ts'],
      },
    },
    files: [],
    references: [
      { path: `./packages/${packageName}/tsconfig.json` },
      { path: './packages/dsh-typert-protocol/tsconfig.json' },
      { path: './packages/dsh-session/tsconfig.json' },
    ],
  }, null, 2) + '\n');

  const generatorUrl = pathToFileURL(join(upstream, 'packages/typert/generator/src/workspace.ts'));
  const { WorkspaceTypertGenerator } = await import(generatorUrl.href);
  const generator = new WorkspaceTypertGenerator(workspace);
  const discovered = generator.discover(['host']);
  if (!discovered.some(candidate => candidate.package === packageName)) {
    throw new Error(`Typert did not discover ${packageName} in the staged Host workspace: ${JSON.stringify(discovered)}`);
  }
  const artifacts = generator.generate([packageName], ['host']);
  const artifact = artifacts.find(candidate => candidate.package === packageName && candidate.face === 'host');
  if (artifact === undefined || artifact.remote === undefined) {
    throw new Error('Typert did not emit both the Host contribution and strict Client Remote projection.');
  }

  const lib = join(packageRoot, 'lib');
  mkdirSync(lib, { recursive: true });
  writeFileSync(join(lib, 'typert.host.js'), artifact.js);
  writeFileSync(join(lib, 'typert.host.d.ts'), artifact.dts);
  writeFileSync(join(lib, 'typert.remote-client.js'), artifact.remote.js);
  writeFileSync(join(lib, 'typert.remote-client.d.ts'), artifact.remote.dts);
  writeFileSync(join(lib, 'typert.remote-client.d.ts.map'), artifact.remote.dtsMap);

  const hostOut = join(projectRoot, 'dist', 'host');
  const clientOut = join(projectRoot, 'dist', 'client');
  mkdirSync(hostOut, { recursive: true });
  mkdirSync(clientOut, { recursive: true });
  cpSync(join(lib, 'typert.host.js'), join(hostOut, 'typert.host.js'));
  cpSync(join(lib, 'typert.host.d.ts'), join(hostOut, 'typert.host.d.ts'));
  cpSync(join(lib, 'typert.remote-client.js'), join(clientOut, 'typert.remote-client.js'));
  cpSync(join(lib, 'typert.remote-client.d.ts'), join(clientOut, 'typert.remote-client.d.ts'));
  cpSync(join(lib, 'typert.remote-client.d.ts.map'), join(clientOut, 'typert.remote-client.d.ts.map'));
  process.stdout.write(`[typert] generated Host and Client Remote artifacts from ${upstreamTag} (${upstreamCommit.slice(0, 12)})\\n`);
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
