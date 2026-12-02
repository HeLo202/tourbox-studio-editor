import {decodeProfile} from './profile.js';
import {decodeWeb,encodeWeb,legacyBytes,validate,equal} from './web-profile.js';
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export const HID_FILTER={vendorId:0xc251,productId:0x2005,usagePage:0xff60,usage:0x61};
export const isStudioDevice=d=>d.vendorId===HID_FILTER.vendorId&&d.productId===HID_FILTER.productId&&d.collections?.some(c=>c.usagePage===HID_FILTER.usagePage&&c.usage===HID_FILTER.usage);
export async function authorizedDevices(hid){return (await hid.getDevices()).filter(isStudioDevice);}
export class StudioDevice {
  constructor(device,{timeoutMs=2500}={}){this.device=device;this.sequence=0;this.tail=Promise.resolve();this.modern=false;this.timeoutMs=timeoutMs;this.testRequested=false;}
  queued(fn){const result=this.tail.then(fn);this.tail=result.catch(()=>{});return result;}
  async bounded(p,message='设备响应超时。请关闭其他连接此设备的网页，再重新连接。'){let timer;try{return await Promise.race([p,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(message)),this.timeoutMs))]);}finally{clearTimeout(timer);}}
  async exchange(bytes){if(!this.device.opened)throw Error('设备已断开');await this.bounded(this.device.sendFeatureReport(0,bytes));const v=await this.bounded(this.device.receiveFeatureReport(0));if(v.byteLength!==64)throw Error('设备报告长度不符');return new Uint8Array(v.buffer,v.byteOffset,v.byteLength).slice();}
  async command(op,params=[],payload){const b=new Uint8Array(64);b[0]=op;b[1]=this.sequence=(this.sequence+1)&255;b.set(params,2);if(payload)b.set(payload,8);const r=await this.exchange(b);if(new TextDecoder().decode(r.subarray(0,4))!=='TBW1'||r[4]!==1||r[5]!==op||r[6]!==b[1])throw Error('固件未支持此功能，或设备被其他页面占用。');if(r[7]===2)throw Error('设备拒绝了无效或已超时的命令');return r;}
  async open(progress=()=>{}){
    let abandoned=false;
    try{
      progress('正在打开 USB 配置接口');
      const opening=this.device.open();
      // A browser open() may settle after our deadline. Release that late handle.
      void opening.then(()=>{if(abandoned)return this.release();}).catch(()=>{});
      await this.bounded(opening,'打开 USB 配置接口超时。请关闭其他设备控制台页面后重试。');
      progress('正在读取设备配置');
      const b=new Uint8Array(64);b[0]=0x10;b[1]=++this.sequence;const r=await this.exchange(b);
      this.modern=new TextDecoder().decode(r.subarray(0,4))==='TBW1'&&r[4]===1&&r[5]===0x10&&r[6]===b[1];
      if(!this.modern&&new TextDecoder().decode(r.subarray(0,4))!=='TBC1')throw Error('所选设备不是 TourBox Studio');
      return await this.read();
    }catch(e){abandoned=true;await this.release().catch(()=>{});throw e;}
  }
  async readLegacy(){const r=await this.exchange(new Uint8Array(64));if(new TextDecoder().decode(r.subarray(0,4))!=='TBC1'||r[4]!==1||r[7]!==40)throw Error('设备配置接口不匹配');decodeProfile(r.slice(8,48));return r.slice(8,48);}
  async readPages(){const b=new Uint8Array(96);for(let page=0;page<2;page++){const r=await this.command(0x11,[page]);if(r[8]!==page||r[9]!==96)throw Error('配置分页无效');b.set(r.subarray(12,60),48*page);}return b;}
  read(){return this.queued(async()=>{const old=await this.readLegacy();return this.modern?decodeWeb(await this.readPages(),old):validate(decodeProfile(old));});}
  identity(){return this.queued(async()=>{const r=await this.command(0x15),v=new DataView(r.buffer);if(v.getUint32(36,true)!==1||v.getUint32(40,true)!==0x26000||v.getUint32(44,true)!==0xad000)throw Error('所选设备的硬件布局不匹配');this.serial=[12,8].map(i=>v.getUint32(i,true).toString(16).padStart(8,'0')).join('').toUpperCase();return this.serial;});}
  async applyLegacy(bytes){const b=new Uint8Array(64);b[0]=1;b.set(bytes,1);const r=await this.exchange(b);if(r[6]!==1||!equal(r.subarray(8,48),bytes))throw Error('设备未确认按键配置');}
  async commit(web){const token=(this.sequence+1)&255;await this.command(0x12,[0,token],web.subarray(0,48));await this.command(0x12,[1,token],web.subarray(48));let r=await this.command(0x13,[token]);for(let i=0;r[7]===3&&i<20;i++){await delay(20);const v=await this.bounded(this.device.receiveFeatureReport(0));r=new Uint8Array(v.buffer,v.byteOffset,v.byteLength);if(r.length!==64||r[5]!==0x13||r[6]!==this.sequence)throw Error('提交响应不匹配');}if(r[7]!==1||!equal(await this.readPages(),web))throw Error('设备配置回读不一致');}
  apply(input){return this.queued(async()=>{if(!this.modern)throw Error('完整改键需要 0.3.0 固件');const p=validate(input);await this.applyLegacy(legacyBytes(p));await this.commit(encodeWeb(p));return p;});}
  applyRGB(rgb){return this.queued(async()=>{if(!this.modern)throw Error('灯效需要 0.3.0 固件');const old=await this.readLegacy(),p=decodeWeb(await this.readPages(),old);p.rgb=rgb;await this.commit(encodeWeb(p));return p;});}
  test(enabled,joystick=false){return this.queued(async()=>{const r=await this.command(0x14,[Number(enabled),Number(joystick)]);this.testRequested=enabled;return r;});}
  status(){return this.queued(async()=>{
    const r=await this.command(0x10),v=new DataView(r.buffer),c=await this.command(0x16),cv=new DataView(c.buffer);
    return {version:`${r[11]}.${r[10]}.${v.getUint16(8,true)}`,mode:r[12],testing:!!r[13],active:r[14],faults:r[15],stable:v.getUint32(16,true),raw:v.getUint32(20,true),
      encoders:[24,28,32].map(i=>v.getInt32(i,true)),adc:[v.getInt16(36,true),v.getInt16(38,true)],adcValid:!!r[40],armed:!!r[41],nfc:!!r[43],rgbFault:!!r[55],
      invalid:[48,50,52].map(i=>v.getUint16(i,true)),counts:Array.from({length:20},(_,i)=>cv.getUint16(8+2*i,true)),generation:cv.getUint16(48,true)};
  });}
  async release(){if(this.device.opened)await this.bounded(this.device.close(),'关闭设备连接超时，请刷新页面。');}
  async close(){try{await this.bounded(this.tail);if(this.device.opened&&this.testRequested)await this.command(0x14,[0]);}finally{this.testRequested=false;await this.release();}}
}
