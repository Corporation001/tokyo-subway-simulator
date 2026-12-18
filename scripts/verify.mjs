// npm run verify [-- --browser]. Isolate the build from any running npm start.
import {spawn,execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {cp,mkdir,mkdtemp,readFile,readdir,realpath,rename,rm,stat,writeFile} from 'node:fs/promises'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {preview} from './preview.mjs'
import {pageMeta} from '../src/page-meta.ts'

const root=fileURLToPath(new URL('../',import.meta.url))
process.chdir(root)
const npm=process.env.npm_execpath
if(!npm)throw Error('Use npm run verify or npm run verify:browser')
const browserOnly=process.argv.includes('--browser')
const artifacts=resolve('artifacts/verification')
await mkdir(artifacts,{recursive:true})
const now=()=>new Date().toISOString()
const out=await mkdtemp(join(artifacts,now().replaceAll(':','-')+'-'))
const run=basename(out)
const save=(name,data)=>writeFile(join(out,name+'.json'),JSON.stringify(data,null,2)+'\n')
const load=async name=>JSON.parse(await readFile(join(out,name+'.json'),'utf8'))
const git=(...args)=>{
  try{return execFileSync('git',['--no-optional-locks',...args],{encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']}).trim()}
  catch{return null}
}
const inputs=['src','public','server','worker','package.json','package-lock.json','tsconfig.json','index.html','LICENSE','ASSETS.md']
async function digest(){
  const hash=createHash('sha256')
  for(const input of [...inputs,'scripts','tests']){
    const files=(await stat(input)).isFile()?[input]:(await readdir(input,{recursive:true,withFileTypes:true}))
      .filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name)).sort()
    for(const path of files){
      hash.update(path.replaceAll('\\','/')).update('\0')
      hash.update(createHash('sha256').update(await readFile(path)).digest())
    }
  }
  return hash.digest('hex')
}
const changes=git('status','--porcelain','--',...inputs,'scripts','tests')
const report={run,started:now(),mode:browserOnly?'browser':'full',version:JSON.parse(await readFile('package.json','utf8')).version,
  head:git('rev-parse','HEAD'),inputsChangedFromHead:changes===null?null:!!changes,node:process.version,os:process.platform,
  live:false,stages:{},status:'failed'}
console.log('artifacts/verification/'+run)
async function execute(label,args,cwd=root,env={}){
  const started=Date.now()
  console.log('\n['+label+']')
  const child=spawn(process.execPath,args,{cwd,windowsHide:true,stdio:['ignore','pipe','pipe'],
    env:{...process.env,NO_COLOR:'1',...env}})
  let log=''
  for(const stream of [child.stdout,child.stderr]){
    stream.setEncoding('utf8')
    stream.on('data',text=>{log+=text;process.stdout.write(text)})
  }
  const code=await new Promise((ok,fail)=>child.once('error',fail).once('close',ok))
  await writeFile(join(out,label+'.log'),log)
  const result={status:code===0?'passed':'failed',code,elapsedMs:Date.now()-started,log:label+'.log'}
  if(label==='unit-tests'){
    const counts=Object.fromEntries([...log.matchAll(/^(?:[#ℹ]\s+)?(tests|pass|fail|cancelled|skipped|todo)\s+(\d+)/gm)].map(m=>[m[1],Number(m[2])]))
    result.counts=counts
    if(!counts.pass||counts.fail||counts.cancelled)result.status='failed'
  }
  return result
}
const skipped=reason=>({status:'skipped',reason})
const failed=error=>({status:'failed',reason:error.message})
async function stage(name,task){
  let result
  try{result=await task()}catch(error){console.error(error);result=failed(error)}
  await save(name,result)
  report.stages[name]=result.status
  return result.status==='passed'
}
async function checkPreview(dist){
  const server=await preview(dist,0)
  try{
    const PORT=String(server.address().port),base='http://127.0.0.1:'+PORT
    const health=await fetch(base+'/api/health')
    if(!health.ok||(await health.json()).status!=='ok')throw Error('Worker health check failed')
    for(const lang of ['ja','en']){
      const html=await fetch(base+'/?lang='+lang)
      const body=await html.text(),meta=pageMeta[lang]
      if(!html.ok||!['<html lang="'+lang+'"',meta.title,meta.description,meta.social,meta.locale].every(s=>body.includes(s)))
        throw Error('Worker HTML language or metadata: '+lang)
    }
    const checks={}
    for(const [name,args] of Object.entries({
      cab:['scripts/test-cab.mjs'],smoke:['scripts/smoke.mjs','--offline'],
      loading:['scripts/test-loading.mjs'],sharing:['scripts/test-sharing.mjs'],
      records:['scripts/test-records.mjs'],
      webApp:['scripts/test-web-app.mjs'],
      platform:['scripts/test-platform.mjs'],
      mascon:['scripts/test-mascon.mjs'],operations:['scripts/test-operations.mjs'],ride:['scripts/measure-ride.mjs']
    })){
      try{checks[name]=await execute(name,args,root,{PORT,VERIFY_DIR:out})}
      catch(error){checks[name]=failed(error)}
    }
    return {status:Object.values(checks).every(c=>c.status==='passed')?'passed':'failed',worker:['health','ja','en'],checks}
  }finally{
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
  }
}
let scratch
try{
  report.inputSha256=await digest()
  await stage('unit-tests',()=>browserOnly?skipped('browser-only'):execute('unit-tests',[npm,'test']))
  const built=await stage('build',async()=>{
    scratch=await mkdtemp(join(out,'workspace-'))
    for(const file of [...inputs,'scripts/build.mjs','scripts/city-data.mjs'])await cp(file,join(scratch,file),{recursive:true})
    return execute('build',[npm,'run','build'],scratch)
  })
  await stage('browser-tests',()=>built?checkPreview(join(scratch,'dist')):skipped('build failed'))
  for(const name of ['performance','audio']){
    await stage(name,async()=>{
      const browser=await load('browser-tests')
      if(!browser.checks?.ride)return skipped('ride not started')
      return load(name)
    })
  }
  report.stableInputs=report.inputSha256===await digest()
  if(!report.stableInputs)report.error='Inputs changed during verification'
  if(report.stableInputs&&Object.entries(report.stages).every(([k,v])=>v==='passed'||(browserOnly&&k==='unit-tests'&&v==='skipped')))report.status='passed'
}catch(error){
  report.error=error.message
  console.error(error)
}finally{
  for(const name of ['unit-tests','build','browser-tests','performance','audio']){
    if(!report.stages[name])await stage(name,()=>skipped('verification interrupted'))
  }
  if(scratch){
    try{
      const path=await realpath(scratch)
      if(dirname(path)!==await realpath(out)||basename(path)!==basename(scratch))throw Error('Unexpected build directory')
      await rm(path,{recursive:true,maxRetries:3})
    }catch(error){report.cleanup=error.message;report.status='failed'}
  }
  report.finished=now()
  await save('summary',report)
  const pointer=join(artifacts,run+'.tmp')
  await writeFile(pointer,JSON.stringify({run,status:report.status,mode:report.mode})+'\n')
  await rename(pointer,join(artifacts,'latest.json'))
  console.log('\n'+report.status+': artifacts/verification/'+run+'/summary.json')
  if(report.status!=='passed')process.exitCode=1
}
