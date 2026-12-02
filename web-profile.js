import {crc32, newProfile, encodeProfile, decodeProfile, validateProfile, KEYS} from './profile.js';
import {PHYSICAL_CONTROLS} from './board-view.js';
export {KEYS};
export const LEGACY_SLOTS=[2,4,6,11,16,5,26,27,28,29];
export const ROTARIES=['main.CE11-1','sub.SW41A','sub.ENC3'];
export const ACTIONS=[
  ...Array.from({length:20},(_,i)=>{
    const c=PHYSICAL_CONTROLS.find(c=>c.matrix===`R${Math.floor(i/5)+1}C${i%5+1}`);
    return {slot:i,ref:c.ref,name:c.label,detail:c.matrix+' · 按压'};
  }),
  ...ROTARIES.flatMap((ref,i)=>['逆时针','顺时针'].map((direction,j)=>({slot:20+i*2+j,ref,name:PHYSICAL_CONTROLS.find(c=>c.ref===ref).label+' '+direction,detail:'旋转'}))),
  ...['向上','向下','向左','向右'].map((name,i)=>({slot:26+i,ref:'main.VR1',name:'摇杆'+name,detail:'模拟轴'}))
];
const int=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
const magic=new TextEncoder().encode('TBWEB001');
export function defaults(name='我的设备') {
  return {format:'tourbox-studio-profile',version:2,name,mode:0,
    actions:Array.from({length:30},()=>({mod:0,key:0})),calibration:newProfile().calibration,
    rgb:{effect:0,brightness:16,r:255,g:110,b:32,speed:5,count:15,order:0},
    encoders:[{steps:2,reverse:false},{steps:2,reverse:false},{steps:4,reverse:false}]};
}
export function validate(input) {
  if(input?.version===1){const old=validateProfile(input),p=defaults(old.name);p.calibration=old.calibration;LEGACY_SLOTS.forEach((slot,i)=>p.actions[slot]=old.actions[i]);return p;}
  if(!input||input.format!=='tourbox-studio-profile'||input.version!==2||typeof input.name!=='string'||!input.name.trim()||input.name.length>40||!int(input.mode,0,1)||!Array.isArray(input.actions)||input.actions.length!==30)throw Error('预设格式无效');
  for(const a of input.actions)if(!a||!int(a.mod,0,255)||!int(a.key,0,115)||(a.key>0&&a.key<4))throw Error('按键参数无效');
  const p=structuredClone(input);
  p.calibration=validateProfile({...newProfile(),actions:LEGACY_SLOTS.map(i=>p.actions[i]),calibration:p.calibration}).calibration;
  const r=p.rgb;
  if(!r||!int(r.effect,0,4)||!int(r.brightness,0,32)||!['r','g','b'].every(k=>int(r[k],0,255))||!int(r.speed,1,10)||!int(r.count,1,15)||!int(r.order,0,1))throw Error('灯光参数超出设备范围');
  if(!Array.isArray(p.encoders)||p.encoders.length!==3||p.encoders.some(e=>![1,2,4].includes(e.steps)||typeof e.reverse!=='boolean'))throw Error('旋钮参数无效');
  p.name=p.name.trim();return p;
}
export function legacyBytes(input){const p=validate(input);return encodeProfile({...newProfile(p.name),actions:LEGACY_SLOTS.map(i=>p.actions[i]),calibration:p.calibration});}
export function encodeWeb(input){
  const p=validate(input),b=new Uint8Array(96),v=new DataView(b.buffer);b.set(magic);b[8]=1;b[9]=p.mode;b[10]=1;
  p.actions.forEach((a,i)=>b.set([a.mod,a.key],12+2*i));
  b.set(['effect','brightness','r','g','b','speed','count','order'].map(k=>p.rgb[k]),72);
  p.encoders.forEach((e,i)=>{b[80+i]=e.steps;b[83+i]=Number(e.reverse);});v.setUint32(92,crc32(b.subarray(0,92)),true);return b;
}
export function decodeWeb(b,legacy,name='设备预设'){
  if(!(b instanceof Uint8Array)||b.length!==96||!magic.every((x,i)=>x===b[i])||b[8]!==1||b[10]>1||b[11]||b.subarray(86,92).some(x=>x)||new DataView(b.buffer,b.byteOffset,96).getUint32(92,true)!==crc32(b.subarray(0,92)))throw Error('设备预设校验失败');
  const old=decodeProfile(legacy,name),p=defaults(name);p.calibration=old.calibration;p.mode=b[9];
  p.actions=p.actions.map((_,i)=>({mod:b[12+2*i],key:b[13+2*i]}));
  if(!b[10])LEGACY_SLOTS.forEach((slot,i)=>p.actions[slot]=old.actions[i]);
  ['effect','brightness','r','g','b','speed','count','order'].forEach((k,i)=>p.rgb[k]=b[72+i]);
  p.encoders=p.encoders.map((_,i)=>{if(b[83+i]>1)throw Error('旋钮反向参数无效');return {steps:b[80+i],reverse:!!b[83+i]};});return validate(p);
}
export function label(a){
  const parts=[];['Ctrl','Shift','Alt','Win / Cmd','右 Ctrl','右 Shift','右 Alt','右 Win'].forEach((n,i)=>{if(a.mod&(1<<i))parts.push(n);});
  if(a.key)parts.push(KEYS.find(([k])=>k===a.key)?.[1]||`HID ${a.key}`);return parts.join(' + ')||'未分配';
}
export function consoleOwned(slot){return !LEGACY_SLOTS.includes(slot);}
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export async function patchPackage(source,manifest,input){
  if(!(source instanceof Uint8Array)||!source.length||source.length%512||source.length>0x10e000)throw Error('UF2 文件无效');
  const out=source.slice(),dv=new DataView(out.buffer),n=out.length/512,img=new Uint8Array(n*256);
  for(let i=0;i<n;i++){
    const b=i*512,expected=[0x0a324655,0x9e5d5157,0x2000,0x26000+i*256,256,i,n,0xada52840];
    if(expected.some((v,j)=>dv.getUint32(b+j*4,true)!==v)||dv.getUint32(b+508,true)!==0x0ab16f30||out.subarray(b+288,b+508).some(x=>x)||expected[3]+256>0xad000)throw Error('UF2 不符合本设备应用分区');
    img.set(out.subarray(b+32,b+288),i*256);
  }
  const m=new DataView(img.buffer),get=o=>m.getUint32(0x100+o,true),text=new TextDecoder();
  if(text.decode(img.subarray(256,264))!=='TBUPD001'||get(8)!==2||get(12)!==1||get(16)!==0x26000||get(20)!==0xad000||get(56)!==0x52840||get(24)<0x30000||get(28)>1)throw Error('固件型号或版本不匹配');
  const end=get(48)-0x26000,oldAt=get(52)-0x26000,webAt=get(60)-0x26000;
  if(end>img.length||Math.ceil(end/256)!==n||end<320||img.subarray(end).some(x=>x)||oldAt<320||oldAt+40>end||oldAt%4||webAt<320||webAt+96>end||webAt%4||!(oldAt+40<=webAt||webAt+96<=oldAt))throw Error('预设记录地址无效');
  if(m.getUint32(0,true)<=0x20000008||m.getUint32(0,true)>0x20040000||m.getUint32(0,true)%8||!m.getUint32(4,true))throw Error('固件向量表无效');
  for(let i=4;i<256;i+=4){const v=m.getUint32(i,true);if(v&&(!(v&1)||(v&~1)<0x26140||(v&~1)>=0x26000+end))throw Error('固件向量越界');}
  decodeWeb(img.slice(webAt,webAt+96),img.slice(oldAt,oldAt+40));
  const normalized=img.slice();normalized.fill(0,oldAt,oldAt+40);normalized.fill(0,webAt,webAt+96);
  const hash=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
  const code=await hash(normalized),build=Array.from(img.subarray(288,304),x=>x.toString(16).padStart(2,'0')).join('');
  if(manifest?.format!=='tourbox-studio-update'||manifest.schema!==2||manifest.hardware_id!==1||manifest.app_start!==0x26000||manifest.app_limit!==0xad000||manifest.image_size!==end||manifest.profile_offset!==oldAt||manifest.web_profile_offset!==webAt||manifest.profile_size!==40||manifest.web_profile_size!==96||manifest.build_id!==build||manifest.version_number!==get(24)||manifest.code_sha256!==code||manifest.uf2_sha256!==await hash(source))throw Error('固件包完整性校验失败');
  const p=validate(input);img.set(legacyBytes(p),oldAt);img.set(encodeWeb(p),webAt);
  for(let i=0;i<n;i++)out.set(img.subarray(i*256,i*256+256),i*512+32);
  return {uf2:out,manifest:{...manifest,uf2_sha256:await hash(out)}};
}
export {equal};
