const fs = require('node:fs');
const [cmd, name, num] = process.argv.slice(2);

function scan(dir) {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir,{withFileTypes:true})) {
    const p = dir+'/'+f.name;
    if (/^(\.|node_modules$|dist$|build$|generated$)/.test(f.name)) continue;
    if (f.isDirectory()) scan(p);
    else if (f.isFile() && /\.[cm]?[jt]sx?$/.test(p) &&
      /stepsChecksum|recordingRevision|saveRecording|recording_steps|importRecording/i.test(fs.readFileSync(p,'utf8')))
      console.log(p);
  }
}

async function main() {
  if (cmd==='inspect') {
    scan('server');
    scan('scripts');
    return;
  }

  if (!['list','show','edit'].includes(cmd))
    throw Error('Use list, show, edit or inspect');

  for (const p of ['server/.env.local','server/.env','.env.local','.env']) {
    if (!process.env.DATABASE_URL && fs.existsSync(p))
      process.loadEnvFile(p);
  }

  const url = process.env.DATABASE_URL;
  if (!url) throw Error('DATABASE_URL missing');

  const req = require('node:module').createRequire(
    process.cwd()+'/server/package.json'
  );

  const db = new (req('pg').Client)({
    connectionString:url,
    connectionTimeoutMillis:6000
  });

  try {
    await db.connect();
    await db.query('BEGIN READ ONLY');

    const schema = new URL(url).searchParams.get('schema') || 'public';
    if (!/^[a-zA-Z_]\w*$/.test(schema)) throw Error('Invalid schema');
    await db.query('SET LOCAL search_path TO "'+schema+'"');

    const {rows} = await db.query(
      'SELECT id,name,origin,revision,step_count FROM recordings WHERE archived=false ORDER BY name'
    );

    const key = s => s.toLowerCase().replace(/[^a-z0-9]/g,'');

    const hits = rows.some(r=>r.id===name)
      ? rows.filter(r=>r.id===name)
      : rows.filter(r=>!name || key(r.name+' '+r.origin).includes(key(name)));

    if (cmd==='list' || !name || hits.length!==1) {
      console.table(hits);
      if (cmd!=='list') console.log('Use the exact recording ID');
      return;
    }

    const r = hits[0];

    const q = await db.query(
      'SELECT * FROM recording_steps WHERE recording_id=$1 ORDER BY step_order',
      [r.id]
    );

    if (!num && cmd==='show') {
      console.table(q.rows.map((s,i)=>({
        row:i+1,
        order:s.step_order,
        action:s.action_type,
        target:s.target||s.selector
      })));
      return;
    }

    const s = q.rows[Number(num)-1];
    if (!s) throw Error('Step not found');

    if (cmd==='show') {
      console.log(s.step_order,s.action_type,s.target,s.selector,s.selectors);
      return;
    }

    await db.query('ROLLBACK');

    const dir = fs.mkdtempSync(
      require('node:os').homedir()+'/.launchhub-draft-'
    );

    const file = dir+'/draft.json';
    fs.writeFileSync(dir+'/original.json',
      JSON.stringify({recording:r,step:s},null,2),{mode:0o600});

    fs.writeFileSync(file,JSON.stringify(s,null,2),{mode:0o600});

    console.log('Local draft:',file);

    require('node:child_process').execFileSync(
      'nano',[file],{stdio:'inherit'}
    );

  } finally {
    await db.end();
  }
}

main().catch(e=>{
  console.error(e.message);
  process.exitCode=1;
});
