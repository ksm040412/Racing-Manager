// 온보드의 기존 원근 투영을 유지하고, 이미지가 준비된 부분만 교체한다.
const paint = {
  mercedes: ['#20e2ce','#bfc4cc'], ferrari: ['#ed0828','#dc0924'],
  mclaren: ['#ff8500','#333743'], redbull: ['#213baf','#191d47'],
  williams: ['#289fee','#1e4cb8'], racingbulls: ['#f3f5ff','#3155d5'],
  haas: ['#ec2843','#626773'], alpine: ['#ff218a','#0088ea'],
  astonmartin: ['#009377','#00654d'], audi: ['#ff5218','#bbbfc3'],
  cadillac: ['#fcfcff','#232632'],
};

function teamSprite(source, id, color) {
  const cv = document.createElement('canvas');
  cv.width = source.width;
  cv.height = source.height;
  const g = cv.getContext('2d');
  const frame = g.createImageData(cv.width, cv.height);
  frame.data.set(source.data);
  const d = frame.data;
  const [wing, body] = (paint[id] || [color, '#bbc1c4']).map(hex =>
    [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)));
  // 유광 도장의 음영과 반사광은 보존한다. 타이어, 배기구, 빗길 표시등은 원본 유지.
  for (let i=0; i<d.length; i+=4) {
    if (!d[i+3]) continue;
    const x = Math.abs((i/4 % cv.width)/cv.width - .5);
    const y = Math.floor(i/4/cv.width)/cv.height;
    const cyan = Math.min(d[i+1], d[i+2]) - d[i];
    const cover = y>.39 && y<.58 && x<.13-(y-.39)*.23 && d[i]>60;
    if (cyan<16 && !cover) continue;
    const target = cyan>=16 ? wing : body;
    const value = cyan>=16 ? Math.max(d[i+1],d[i+2]) : d[i];
    const shine = Math.max(0,(value-190)/65) * (cyan>=16 ? d[i]/255 : .85);
    for (let k=0;k<3;k++) d[i+k] = target[k]*Math.min(1,value/187)*(1-shine)+255*shine;
  }
  g.putImageData(frame,0,0);
  return cv;
}

// 멀리 있는 차와 건물은 표시 크기에 가까운 축소본을 재사용한다.
function scaledImage(source, size, cache) {
  let img = source;
  let level = 0;
  while (img.width >= 64 && img.width >= size * 2) {
    if (!cache[level]) {
      const small = document.createElement('canvas');
      small.width = Math.round(img.width / 2);
      small.height = Math.round(img.height / 2);
      small.getContext('2d').drawImage(img, 0, 0, small.width, small.height);
      cache[level] = small;
    }
    img = cache[level++];
  }
  return img;
}

export function onboardArt(monaco, wake) {
  const cars = new Map();
  const facades = [];
  let rearPixels;
  function load(path) {
    const image = new Image();
    image.onload = wake;
    image.src = path;
    return image;
  }
  const rear = load('assets/cars/rear.webp');
  const coast = monaco && load('assets/circuits/monaco-harbour.webp');
  const blocks = monaco && load('assets/circuits/monaco-buildings.webp');
  let texture;
  return {
    grain(ctx) {
      if (!texture) {
        const tile = document.createElement('canvas');
        tile.width = tile.height = 128;
        const g = tile.getContext('2d');
        const pixels = g.createImageData(128,128);
        let seed = 61;
        for (let i=0; i<pixels.data.length; i+=4) {
          seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
          pixels.data[i] = pixels.data[i+1] = pixels.data[i+2] = seed >>> 24;
          pixels.data[i+3] = 21;
        }
        g.putImageData(pixels,0,0);
        texture = ctx.createPattern(tile,'repeat');
      }
      ctx.fillStyle = texture;
      ctx.fill();
    },
    rear(c, width) {
      if (!rear.naturalWidth || !c.teamId) return null;
      if (!rearPixels) {
        const cv = document.createElement('canvas');
        cv.width = rear.width;
        cv.height = rear.height;
        const g = cv.getContext('2d', { willReadFrequently: true });
        g.drawImage(rear,0,0);
        rearPixels = g.getImageData(0,0,cv.width,cv.height);
      }
      if (!cars.has(c.teamId)) cars.set(c.teamId, {
        source: teamSprite(rearPixels,c.teamId,c.color), levels: []
      });
      const car = cars.get(c.teamId);
      return scaledImage(car.source, width, car.levels);
    },
    backdrop(ctx,w,h,horizon,shift) {
      if (!coast.naturalWidth) return false;
      const height = Math.max(horizon*1.06, w/3);
      const width = height*coast.width/coast.height;
      const x = (w-width)*(.5+.48*Math.sin(shift/320));
      ctx.fillStyle='#328d9c';
      ctx.fillRect(0,0,w,h);
      ctx.drawImage(coast,x,horizon-height*.94,width,height);
      return true;
    },
    building(ctx,sp,x,y,px,dpr) {
      if (sp.type!=='building' || !blocks.naturalWidth) return false;
      const tile = blocks.width/3;
      const w = sp.w*px*.84, h = Math.max(w*1.62,sp.h*px*1.12);
      const index = sp.v % 3;
      if (!facades[index]) {
        const source = document.createElement('canvas');
        source.width = tile - 8;
        source.height = blocks.height;
        source.getContext('2d').drawImage(blocks,index*tile+4,0,source.width,source.height,0,0,source.width,source.height);
        facades[index] = { source, levels: [] };
      }
      const facade = facades[index];
      const img = scaledImage(facade.source, Math.max(w,h/2)*dpr, facade.levels);
      ctx.drawImage(img,x-w/2,y-h,w,h);
      return true;
    },
  };
}
