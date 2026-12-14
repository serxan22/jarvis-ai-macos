import { packager } from '@electron/packager';
import { sign } from '@electron/osx-sign';
import { basename,dirname,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { chmod,readdir } from 'node:fs/promises';

const run=promisify(execFile);
const root=dirname(fileURLToPath(import.meta.url));
const output=process.argv[2];
if(process.platform!=='darwin'||!output)throw new Error('Run the installer on macOS.');

const nativeDir=join(root,'app','native');
try{
  await run('/usr/bin/xcode-select',['-p'],{timeout:3000});
  const {stdout}=await run('/usr/bin/xcrun',['--find','swiftc'],{timeout:6000});
  const {stdout:sdk}=await run('/usr/bin/xcrun',['--sdk','macosx','--show-sdk-path'],{timeout:6000});
  const binary=join(nativeDir,'JarvisNative');
  await run(stdout.trim(),['-O','-sdk',sdk.trim(),'-target',(process.arch==='arm64'?'arm64':'x86_64')+'-apple-macosx13.0',
    join(nativeDir,'JarvisNative.swift'),'-o',binary],{timeout:150000,maxBuffer:1024*1024});
  await chmod(binary,0o755);
  console.log('Native Accessibility və Vision köməkçisi hazırdır.');
}catch(e){
  if(e.stderr)console.error(String(e.stderr).slice(0,3500));
  console.warn('Native köməkçi yığılmadı. Quraşdırma AppleScript və JavaScript for Automation dəstəyi ilə davam edir.');
}

const paths=await packager({
  dir:join(root,'app'),out:output,platform:'darwin',arch:process.arch,
  electronVersion:'45.6.1',name:'JARVIS AI',appBundleId:'com.serxan.jarvisai',appVersion:'2.1.0',
  buildVersion:'210',appCategoryType:'public.app-category.productivity',darwinDarkModeSupport:true,
  icon:join(root,'app','assets','Jarvis.icns'),asar:false,prune:false,
  extendInfo:{
    NSMicrophoneUsageDescription:'JARVIS səsli əmrlər üçün Mac mikrofonundan istifadə edir.',
    NSAppleEventsUsageDescription:'Sənin əmrlərin əsasında brauzer, Notes, Finder və musiqi proqramlarını idarə etmək üçün.',
    NSDesktopFolderUsageDescription:'Sənin əmrinlə Desktop fayllarından istifadə etmək üçün.',
    NSDownloadsFolderUsageDescription:'Sənin əmrinlə Downloads fayllarından istifadə etmək üçün.',
    NSDocumentsFolderUsageDescription:'Sənin əmrinlə Documents fayllarından istifadə etmək üçün.',
    NSBluetoothAlwaysUsageDescription:'JARVIS JBL Charge 5 qoşulmasını göstərir.',
    NSLocalNetworkUsageDescription:'Lokal panel iPad və digər cihazlardan idarəetmə üçün istifadə olunur.'
  }
});
if(paths.length!==1)throw new Error('macOS tətbiqi yığılmadı.');
const bundle=join(paths[0],'JARVIS AI.app');
// Apple rejects FinderInfo and resource forks in signed bundles. Clean only the fresh staging bundle.
for(const attribute of ['com.apple.FinderInfo','com.apple.ResourceFork']){
  await run('/usr/bin/xattr',['-r','-d',attribute,bundle]).catch(()=>{});
}
const attributes=await run('/usr/bin/xattr',['-r',bundle],{maxBuffer:1024*1024});
if(/com\.apple\.(FinderInfo|ResourceFork)/.test(attributes.stdout))
  throw new Error('Yığılmış paketin FinderInfo və ya resource fork atributu təmizlənmədi.');
const identity=process.env.JARVIS_CODESIGN_IDENTITY?.trim()||'-';
const hardened=identity!=='-';
const mainEntitlements=['com.apple.security.cs.allow-jit','com.apple.security.device.audio-input',
  'com.apple.security.device.bluetooth','com.apple.security.automation.apple-events'];
await sign({app:bundle,platform:'darwin',identity,identityValidation:hardened,gatekeeperAssess:false,
  preAutoEntitlements:false,strictVerify:true,
  optionsForFile:file=>({
    hardenedRuntime:hardened,
    ...(file===bundle||basename(file)==='JarvisNative'?{entitlements:mainEntitlements}:{}),
    ...(!hardened?{timestamp:'none'}:{})
  })});
await run('/usr/bin/codesign',['--verify','--deep','--strict','--all-architectures',bundle],{timeout:60000});
const frameworks=join(bundle,'Contents','Frameworks');
const holders=[bundle,join(frameworks,'Electron Framework.framework'),
  ...(await readdir(frameworks)).filter(name=>/ Helper.*\.app$/.test(name)).map(name=>join(frameworks,name))];
const teams=new Set();
for(const holder of holders){
  const {stderr}=await run('/usr/bin/codesign',['-dv','--verbose=4',holder],{timeout:12000});
  const team=stderr.match(/^TeamIdentifier=(.+)$/m)?.[1]?.trim();
  if(!team)throw new Error('İmzalanmış komponentin Team Identifier dəyəri yoxlanmadı.');
  teams.add(team);
}
if(teams.size!==1)throw new Error('Electron Framework və Helper proseslərində Team Identifier uyğun deyil.');
console.log(hardened?'Bütün komponentlər eyni sertifikatla Hardened Runtime altında imzalandı.':
  'Bütün komponentlər vahid lokal ad-hoc imza ilə yoxlandı.');
