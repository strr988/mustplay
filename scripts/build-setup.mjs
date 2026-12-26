import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const { version, productName } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const prefix = productName + ' ' + version + '/'
const base = join(root, 'release', productName + '-' + version)
const zip = base + '-win-x64.zip'
const files = base + '-files.txt'
const remover = base + '-Uninstall.exe'
const setup = base + '-Setup-x64.exe'
const source = join(root, 'scripts', 'windows-setup.cs')
const compiler = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
const entries = execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-tf', zip], { encoding: 'utf8' })
  .split(/\r?\n/).filter(path => path && !path.endsWith('/'))
if (!entries.length || entries.some(path => !path.startsWith(prefix))) throw new Error('Unexpected package layout')
writeFileSync(files, entries.map(path => path.slice(prefix.length)).join('\n'))
const options = ['/nologo', '/target:winexe', '/platform:x64', '/win32icon:' + join(root, 'src/assets/mustplay.ico'),
  '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll', '/reference:Microsoft.CSharp.dll']
execFileSync(compiler, [...options, '/define:UNINSTALL', '/resource:' + files + ',files', '/out:' + remover, source], { stdio: 'inherit' })
execFileSync(compiler, [...options, '/resource:' + zip + ',mustplay.zip', '/resource:' + remover + ',uninstaller',
  '/out:' + setup, source], { stdio: 'inherit' })
console.log(setup)
