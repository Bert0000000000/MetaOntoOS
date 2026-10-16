/* Cached luminous ontology spheres and decorative particles.
 * Decorations never create ontology objects. */
(() => {
  'use strict';
  const tau=Math.PI*2;
  const random=i=>{const n=Math.sin(i*127.1+311.7)*43758.5453;return n-Math.floor(n);};
  const stars=Array.from({length:190},(_,i)=>({x:random(i+1),y:random(i+901),z:.2+random(i+505)*.8,phase:random(i+321)*tau}));
  const sphere=(i,count)=>{const y=1-2*(i+.5)/count,r=Math.sqrt(1-y*y),a=i*Math.PI*(3-Math.sqrt(5));return {x:Math.cos(a)*r,y,z:Math.sin(a)*r};};
  // The visible paths and ontology particles use the same three-dimensional
  // orbital coordinates. These samples are decorations, never extra objects.
  const orbitalPoint=(angle,band)=>{
    const tilt=-.95+(band%3)*.95,a=Math.cos(angle),b=Math.sin(angle),r=1.02+Math.floor(band/3)*.16;
    return {x:(a*Math.cos(tilt)-b*.42*Math.sin(tilt))*r,y:(a*Math.sin(tilt)+b*.42*Math.cos(tilt))*r,z:b*.9075*r};
  };
  // Match the website NeuralField's connected surface, inside the outer orbits.
  // This mesh is decorative and never participates in ontology relationships.
  const fieldRadius=.82;
  const nucleus=Array.from({length:340},(_,i)=>{const p=sphere(i,340);return{x:p.x*fieldRadius,y:p.y*fieldRadius,z:p.z*fieldRadius};});
  const orbitPaths=Array.from({length:3},(_,band)=>Array.from({length:97},(_,i)=>orbitalPoint(i*tau/96,band)));
  const nucleusLinks=[];
  for(let i=0;i<nucleus.length;i++)for(let j=i+1;j<nucleus.length;j++)if(Math.hypot(nucleus[i].x-nucleus[j].x,nucleus[i].y-nucleus[j].y,nucleus[i].z-nucleus[j].z)<.245*fieldRadius)nucleusLinks.push([i,j]);
  function rotation(yaw,pitch) {
    const c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    return (p,x,y,r)=>{const xx=p.x*c-p.z*s,z=p.x*s+p.z*c,yy=p.y*cp-z*sp,zz=p.y*sp+z*cp,scale=1/(1-zz*.23);return {x:x+xx*r*scale,y:y+yy*r*scale,z:zz};};
  }
  window.createOrbitCosmos=ctx=>{
    let dark=false,colors,silver,bursts=[],serial=0;
    let pointer={x:0,y:0},drift={x:0,y:0};
    const glows=new Map();
    let balls=[];
    function sphereTexture(palette) {
      const body=document.createElement('canvas'),halo=document.createElement('canvas');
      body.width=body.height=halo.width=halo.height=128;
      const brush=body.getContext('2d'),light=brush.createRadialGradient(43,39,3,75,79,68);
      light.addColorStop(0,palette[0]);light.addColorStop(.2,palette[1]);light.addColorStop(.53,palette[2]);light.addColorStop(1,palette[3]);
      brush.fillStyle=light;brush.beginPath();brush.arc(64,64,56,0,tau);brush.fill();
      const edge=brush.createRadialGradient(64,64,40,64,64,57);
      edge.addColorStop(0,palette[4]+'00');edge.addColorStop(.74,palette[4]+'28');edge.addColorStop(1,palette[4]+'e6');
      brush.fillStyle=edge;brush.fill();
      // A cached particle lattice gives each ontology an energy-shell surface.
      // It remains legible at small sizes without a live shader per node.
      brush.strokeStyle=palette[4];brush.lineWidth=.55;brush.globalAlpha=.24;
      for(const tilt of [-.6,.6]){brush.beginPath();brush.ellipse(64,64,52,19,tilt,0,tau);brush.stroke();}
      for(let i=0;i<125;i++){
        const p=sphere(i,125),depth=(p.z+1)/2,size=i%13===0?1.5:.7;
        brush.globalAlpha=.16+depth*.55;brush.fillStyle=i%5===0?'#ffffff':palette[4];
        brush.fillRect(64+p.x*53-size/2,64+p.y*53-size/2,size,size);
      }
      brush.globalAlpha=1;
      const glowBrush=halo.getContext('2d'),glow=glowBrush.createRadialGradient(64,64,0,64,64,64);
      glow.addColorStop(0,palette[4]+'b8');glow.addColorStop(.4,palette[4]+'68');glow.addColorStop(.7,palette[4]+'28');glow.addColorStop(1,palette[4]+'00');
      glowBrush.fillStyle=glow;glowBrush.fillRect(0,0,128,128);
      return {body,halo,rim:palette[4]};
    }
    const mix=(a,b,t)=>'#'+[1,3,5].map(index=>Math.round(parseInt(a.slice(index,index+2),16)*(1-t)+parseInt(b.slice(index,index+2),16)*t).toString(16).padStart(2,'0')).join('');
    function setTheme(theme,tokens={}) {
      dark=theme==='dark';
      const accent=tokens.accent||(dark?'#d8b871':'#087ea4'),ink=tokens.ink||(dark?'#f5f1e8':'#23272f'),background=tokens.background||(dark?'#10100f':'#f6f7f9');
      colors=[ink,mix(accent,ink,.4),accent];silver=accent;glows.clear();
      balls=[accent,mix(accent,ink,.24),mix(accent,background,.2)].map(base=>sphereTexture([
        mix(base,'#ffffff',.85),mix(base,'#ffffff',.38),base,mix(base,dark?background:ink,dark?.82:.45),base
      ]));
    }
    setTheme('light');
    const point=(x,y,width,height)=>{pointer={x:(x/width-.5)*2,y:(y/height-.5)*2};};
    const resetPointer=()=>{pointer={x:0,y:0};};
    function glow(x,y,r,color,alpha) {
      let texture=glows.get(color);
      if(!texture){
        texture=document.createElement('canvas');texture.width=texture.height=32;
        const brush=texture.getContext('2d'),gradient=brush.createRadialGradient(16,16,0,16,16,16);
        gradient.addColorStop(0,color);gradient.addColorStop(.22,color+'99');gradient.addColorStop(1,color+'00');brush.fillStyle=gradient;brush.fillRect(0,0,32,32);glows.set(color,texture);
      }
      ctx.globalAlpha=alpha;ctx.drawImage(texture,x-r,y-r,r*2,r*2);
    }
    function burst(x,y,time,power=1,count=76) {
      bursts=bursts.slice(-3);const seed=++serial*137;
      bursts.push({x,y,time,power,particles:Array.from({length:Math.min(count,76)},(_,i)=>({angle:random(seed+i)*tau,speed:(30+random(seed+i+89)*165)*power,size:.65+random(seed+i+278)*1.4,color:i%3}))});
    }
    function background({width,height,time,quiet}) {
      drift.x+=(pointer.x-drift.x)*.045;drift.y+=(pointer.y-drift.y)*.045;
      const count=width<600?70:stars.length;
      for(let i=0;i<count;i++) {
        const star=stars[i],speed=quiet?0:time*.24*star.z;
        const x=((star.x*width+drift.x*star.z*10+speed)%width+width)%width,y=((star.y*height+drift.y*star.z*7)%height+height)%height;
        ctx.fillStyle=colors[0];ctx.globalAlpha=(dark?.06:.04)+star.z*(dark?.19:.12);
        if(!quiet)ctx.globalAlpha*=.8+.2*Math.sin(time*.55+star.phase);
        const size=i%29===0?1.3:.65;ctx.fillRect(x,y,size,size);
      }
      ctx.globalAlpha=1;
    }
    function field({width,height,time,mode,radius:r,alpha,intro,selected=false,yaw=0,pitch=0}) {
      if(selected||mode!=='3d')return;
      const x=width*.5,y=height*.5,spin=rotation(yaw,pitch),fade=alpha*(.45+.55*intro);
      ctx.save();
      glow(x,y,r*.9,silver,fade*(dark?.28:.09));
      ctx.strokeStyle=silver;ctx.lineWidth=.65;
      for(const back of [true,false]){
        ctx.globalAlpha=fade*(back?(dark?.075:.085):(dark?.24:.22));
        ctx.beginPath();
        for(const ring of orbitPaths){
          let drawing=false;
          for(const p of ring){const q=spin(p,x,y,r);if((q.z<0)!==back){drawing=false;continue;}if(drawing)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);drawing=true;}
        }
        ctx.stroke();
      }
      const points=nucleus.map(p=>spin(p,x,y,r));
      // Batch the fixed topology by depth so the front reads as a curved shell.
      ctx.lineWidth=.65;
      for(let layer=0;layer<4;layer++){
        ctx.globalAlpha=fade*(dark?.06+layer*.07:.055+layer*.075);ctx.beginPath();
        for(const [a,b] of nucleusLinks){
          const start=points[a],end=points[b],depth=(start.z+end.z)/(4*fieldRadius)+.5;
          if(Math.min(3,Math.floor(depth*4))!==layer)continue;
          ctx.moveTo(start.x,start.y);ctx.lineTo(end.x,end.y);
        }
        ctx.stroke();
      }
      const signals=width<600?18:36;
      for(let i=0;i<signals;i++){
        const [a,b]=nucleusLinks[(i*29+17)%nucleusLinks.length],start=points[a],end=points[b];
        if(start.z+end.z<-.4*fieldRadius)continue;
        const progress=(time*.38+i*.173)%1,tail=Math.max(0,progress-.3),opacity=fade*Math.sin(progress*Math.PI)*(dark?.85:.76);
        const px=start.x+(end.x-start.x)*progress,py=start.y+(end.y-start.y)*progress;
        const tx=start.x+(end.x-start.x)*tail,ty=start.y+(end.y-start.y)*tail;
        const trail=ctx.createLinearGradient(tx,ty,px,py);
        trail.addColorStop(0,silver+'00');trail.addColorStop(1,silver);
        ctx.globalAlpha=opacity;ctx.strokeStyle=trail;ctx.lineWidth=1.4;
        ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(px,py);ctx.stroke();
        glow(px,py,4,silver,opacity*.25);
        ctx.fillStyle=silver;ctx.globalAlpha=opacity;ctx.beginPath();ctx.arc(px,py,1.35,0,tau);ctx.fill();
      }
      ctx.fillStyle=silver;
      for(let i=0;i<points.length;i++){
        const p=points[i],depth=(p.z/fieldRadius+1)*.5;ctx.globalAlpha=fade*(.16+depth*.58)*(dark?1:.82);
        const size=i%31===0?2.2:.85;ctx.fillRect(p.x-size/2,p.y-size/2,size,size);
      }
      // Moving arc heads, an orbital scan, and sparse peripheral sparks echo
      // the website's NeuralField without full-screen postprocessing passes.
      for(let band=0;band<orbitPaths.length;band++){
        for(let satellite=0;satellite<2;satellite++){
          const angle=time*(.16+band*.018)*(band%2?1:-1)+band*.8+satellite*Math.PI;
          ctx.strokeStyle=silver;ctx.beginPath();
          for(let tail=16;tail>=0;tail--){const p=spin(orbitalPoint(angle-tail*.016,band),x,y,r);if(tail===16)ctx.moveTo(p.x,p.y);else ctx.lineTo(p.x,p.y);}
          ctx.globalAlpha=fade*(dark?.52:.44);ctx.lineWidth=1.1;ctx.stroke();
          const head=spin(orbitalPoint(angle,band),x,y,r);
          glow(head.x,head.y,width<600?4:6,silver,fade*.36);
          ctx.fillStyle=silver;ctx.globalAlpha=fade*.8;ctx.beginPath();ctx.arc(head.x,head.y,1.4,0,tau);ctx.fill();
        }
      }
      const shellRadius=r*fieldRadius,scanY=Math.sin(time*.4)*shellRadius*.92;
      ctx.strokeStyle=silver;ctx.lineWidth=.75;ctx.globalAlpha=fade*(dark?.22:.18);
      ctx.beginPath();ctx.ellipse(x,y+scanY,Math.sqrt(shellRadius*shellRadius-scanY*scanY),shellRadius*.12,0,0,tau);ctx.stroke();
      ctx.lineWidth=.5;
      const count=width<600?12:24;
      for(let i=0;i<count;i++){
        const angle=random(i+818)*tau+time*.025,reach=r*(1.28+random(i+31)*.4),px=x+Math.cos(angle)*reach,py=y+Math.sin(angle)*reach*.72;
        ctx.globalAlpha=fade*(.06+random(i+65)*.14);ctx.fillStyle=silver;ctx.fillRect(px,py,i%7===0?2:1,1);
        if(i%4===0){ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px-Math.cos(angle)*7,py-Math.sin(angle)*7);ctx.stroke();}
      }
      ctx.restore();
    }
    function neuron({x,y,radius:r,time,seed=0,family=0,alpha=1,active=false,compact=false,knowledge=false}) {
      if(alpha<.02||r<1)return;
      const ball=balls[Math.abs(family)%balls.length],breath=1+Math.sin(time*1.35+seed*.7)*.055,haloRadius=r*(compact?2.9:2.7)*breath;
      ctx.save();
      if(knowledge){
        if(r>7||active){ctx.globalAlpha=alpha*(dark?.30:.15);ctx.drawImage(ball.halo,x-haloRadius,y-haloRadius,haloRadius*2,haloRadius*2);}
        ctx.fillStyle=ball.rim;ctx.globalAlpha=alpha*(dark?.72:.66);ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fill();
        ctx.globalAlpha=alpha;ctx.strokeStyle=ball.rim;ctx.lineWidth=.65;ctx.stroke();
        // Keep the flat node clean; an ink-colored spot is not a sphere highlight.
        ctx.restore();return;
      }
      ctx.globalAlpha=alpha*(dark?(active?1:.82):.5);ctx.drawImage(ball.halo,x-haloRadius,y-haloRadius,haloRadius*2,haloRadius*2);
      // The opaque sphere carries volume and a fixed highlight; its visible body
      // stays inside the measured hit slot. Only its halo breathes over time.
      ctx.globalAlpha=alpha;ctx.drawImage(ball.body,x-r,y-r,r*2,r*2);
      if(active&&!compact){
        ctx.strokeStyle=ball.rim;ctx.lineWidth=1;ctx.globalAlpha=alpha*(dark?.4:.32);
        ctx.beginPath();ctx.arc(x,y,r*1.12,0,tau);ctx.stroke();
        ctx.globalAlpha=alpha*.85;ctx.lineWidth=1.5;
        ctx.beginPath();ctx.arc(x,y,r*1.12,time*.35+seed,time*.35+seed+1.05);ctx.stroke();
      }
      ctx.restore();
    }
    function explosions(time,quiet) {
      if(quiet){bursts=[];return;}
      bursts=bursts.filter(b=>time-b.time<1.35);ctx.save();if(dark)ctx.globalCompositeOperation='lighter';
      for(const b of bursts) {
        const age=Math.max(0,time-b.time),fade=Math.pow(Math.max(0,1-age/1.35),2),travel=(1-Math.exp(-age*2.5))*.8;
        for(const p of b.particles) {
          const distance=travel*p.speed,x=b.x+Math.cos(p.angle)*distance,y=b.y+Math.sin(p.angle)*distance;
          ctx.globalAlpha=fade*.85;ctx.fillStyle=colors[p.color];ctx.beginPath();ctx.arc(x,y,p.size*(.6+fade*.4),0,tau);ctx.fill();
          ctx.globalAlpha=fade*.25;ctx.strokeStyle=colors[p.color];ctx.lineWidth=.6;
          ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-Math.cos(p.angle)*7*fade,y-Math.sin(p.angle)*7*fade);ctx.stroke();
        }
      }
      ctx.restore();
    }
    return {setTheme,point,resetPointer,burst,glow,background,field,neuron,explosions,orbitalPoint};
  };
})();
