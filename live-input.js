// Visual displacement only: the physical encoder's detents per revolution are
// not specified. A configured step advances the marker by 15 degrees.
export function rotationDegrees(phases,steps=1,reverse=false){return phases/steps*15*(reverse?-1:1);}
