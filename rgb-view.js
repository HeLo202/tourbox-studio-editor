import {PCB_LAYOUT} from './pcb-data.js';
import {RGB_LEDS} from './rgb-data.js';
export {RGB_LEDS};

export function rgbBoardMarkup(){
  const b=PCB_LAYOUT.main;
  const path=RGB_LEDS.map(p=>`${p.x},${p.y}`).join(' ');
  return `<rect class="pcb-outline pcb-main" x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" rx="${b.radius}"/>
    <text class="pcb-board-label" x="${b.x+3}" y="5">主板 · 顶视定位</text>
    <polyline class="rgb-data-path" points="${path}"/>
    ${RGB_LEDS.map(p=>`<g class="rgb-led-position" data-led-number="${p.number}" role="button" tabindex="0" aria-label="第 ${p.number} 颗 RGB，${p.ref}" aria-pressed="false" transform="translate(${p.x} ${p.y})"><title>${p.number} · ${p.ref}</title><circle r="3.5"/><text class="rgb-led-number" y=".2">${p.number}</text><text class="rgb-led-ref" y="6">${p.ref}</text></g>`).join('')}`;
}
