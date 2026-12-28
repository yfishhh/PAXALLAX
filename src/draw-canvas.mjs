// GPU passes use a plain canvas on the desktop and an OffscreenCanvas
// inside the library worker. No document or media bridge is exposed there.
export const drawCanvas=()=>typeof document==='undefined'?new OffscreenCanvas(1,1):document.createElement('canvas')
