import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const build = mkdtempSync(join(tmpdir(), 'natal-solidario-tests-'));
function run(args) {
  const result = spawnSync(process.execPath, args, {
    cwd:root,
    stdio:'inherit',
    env:{
      ...process.env,
      DATABASE_URL:'',
      NODE_PATH:join(root,'node_modules')
    }
  });
  if(result.error) throw result.error;
  if(result.signal) throw new Error('Process interrupted: '+result.signal);
  return result.status ?? 1;
}
try {
  const compile = run([join(root,'node_modules/typescript/bin/tsc'),'-p','tsconfig.tests.json','--outDir',build]);
  if(compile!==0) process.exitCode=compile;
  else {
    const dir=join(build,'tests');
    const tests=readdirSync(dir).filter(name=>name.endsWith('.test.js')).map(name=>join(dir,name));
    if(tests.length===0) throw new Error('No compiled tests found');
    process.exitCode=run(['--test',...tests]);
  }
} catch(error) {
  console.error(error);
  process.exitCode=1;
} finally {
  rmSync(build,{recursive:true,force:true});
}
