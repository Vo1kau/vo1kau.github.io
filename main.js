'use strict';
const $ = selector => document.querySelector(selector);
const mobileMode=matchMedia('(pointer:coarse)').matches || innerWidth<780;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const pointer = {x: 0, y: 0, active: false};
const state = {bass: 0, progress: 0, snow: 1, locked: false};
const damp = (a,b,rate,dt) => a+(b-a)*(1-Math.exp(-rate*dt));

async function createWorld(){
  const [T,{EffectComposer},{RenderPass},{ShaderPass},{UnrealBloomPass},{OutputPass},{Reflector}] = await Promise.all([
    import('three'),import('three/addons/postprocessing/EffectComposer.js'),
    import('three/addons/postprocessing/RenderPass.js'),import('three/addons/postprocessing/ShaderPass.js'),
    import('three/addons/postprocessing/UnrealBloomPass.js'),import('three/addons/postprocessing/OutputPass.js'),
    import('three/addons/objects/Reflector.js')
  ]);
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(54,1,.08,170);
  camera.position.set(0,3.8,11);
  scene.add(camera);
  const renderer = new T.WebGLRenderer({alpha:false, antialias:false,powerPreference:'high-performance'});
  $('#world').append(renderer.domElement);
  const compact = mobileMode;
  scene.fog = new T.FogExp2(0x292655,.022);
  const clock = {value:0};
  const moonX={value:.31};
  const sky = new T.Mesh(new T.SphereGeometry(124,48,32),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{time:clock,moonX},
    vertexShader:`varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 dir;uniform float time,moonX;
    float hash(vec2 p){return fract(sin(dot(p,vec2(23.23,74.77)))*41712.41);}
    void main(){
      vec3 ray=normalize(dir);
      vec3 color=mix(vec3(.006,.003,.026),vec3(.112,.058,.38),exp(-max(0.,ray.y)*7.));
      vec2 uv=ray.xy/max(.1,-ray.z);
      // Curved luminous curtains: layered filaments at different depths.
      float x=uv.x;
      for(int i=0;i<4;i++){
        float f=float(i);
        float offset=x+f*.08+time*.012;
        float arc=.24+.075*sin(offset*6.)+.032*cos(offset*10.+f*.7)+f*.023;
        float dy=uv.y-arc;
        float streak=.72+.17*sin(90.*offset+sin(offset*55.)*2.)+.11*sin(offset*167.);
        float ribbon=exp(-abs(dy)*(dy>0.?14.:65.))*streak;
        vec3 hue=mix(vec3(.016,.039,.19),vec3(.045,.31,.38),.5+.5*sin(offset*5.+f));
        color+=hue*ribbon*.53*smoothstep(.04,.22,ray.y);
      }
      float dist=length(uv-vec2(moonX,.315));
      color+=vec3(.45,.46,.95)*exp(-dist*13.);
      color+=vec3(2.,2.2,3.)*(1.-smoothstep(.032,.033,dist));
      vec2 cell=uv*100.;
      float seed=hash(floor(cell));
      color+=vec3(.74,.85,1.)*step(.94,seed)*(1.-smoothstep(.0,.13,length(fract(cell)-.5)))*(.7+.3*sin(time+seed*300.));
      gl_FragColor=vec4(color,1.);
    }`
  }));
  sky.renderOrder=-5;
  scene.add(sky);
  const moonlight=new T.DirectionalLight(0xbddcff,2.4);
  moonlight.position.set(10,12,-16);
  scene.add(moonlight,new T.HemisphereLight(0xb7adff,0x1b1038,1.3));
  const rim=new T.PointLight(0x8054ff,175,38);
  rim.position.set(-5,5,-11);scene.add(rim);

  // Ridged fractal terrain. Two banks recede into a third mountain range.
  function noise(x,z){
    const hash=(i,j)=>{const a=Math.sin(i*42.13+j*23.79)*4517;return a-Math.floor(a)};
    const i=Math.floor(x), j=Math.floor(z);
    const u=x-i,v=z-j;
    return (1-v)*((1-u)*hash(i,j)+u*hash(i+1,j))+v*((1-u)*hash(i,j+1)+u*hash(i+1,j+1));
  }
  // A seamless height atlas: broad fractures, granular rock and narrow seams.
  const rng=T.MathUtils.seededRandom;
  const N=512, pixels=new Uint8Array(N*N*4);
  rng(24871);
  const field=Float32Array.from({length:N*N},()=>rng());
  function periodic(x,y,n){
    const i=Math.floor(x),j=Math.floor(y),mask=n-1;
    const a=(j&mask)*N,b=((j+1)&mask)*N;
    const c=i&mask,d=(i+1)&mask;
    let u=x-i,v=y-j;
    u=u*u*(3-2*u);v=v*v*(3-2*v);
    return (field[a+c]*(1-u)+field[a+d]*u)*(1-v)+(field[b+c]*(1-u)+field[b+d]*u)*v;
  }
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    let mass=0,seam=0,weight=.45;
    for(let n=4;n<=256;n*=2){
      const f=periodic(x*n/N,y*n/N,n);
      mass+=weight*f;
      seam+=weight*(1-Math.abs(2*f-1));
      weight*=.58;
    }
    const idx=4*(y*N+x);
    pixels[idx]=Math.min(255,mass*240);
    pixels[idx+1]=Math.min(255,seam*240);
    pixels[idx+2]=field[y*N+x]*255;
    pixels[idx+3]=255;
  }
  const strata=new T.DataTexture(pixels,N,N);
  strata.wrapS=strata.wrapT=T.RepeatWrapping;
  strata.generateMipmaps=true;
  strata.minFilter=T.LinearMipmapLinearFilter;
  strata.magFilter=T.LinearFilter;
  strata.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy());
  strata.needsUpdate=true;

  const stone=new T.MeshStandardMaterial({roughness:.91});
  stone.onBeforeCompile=shader=>{
    shader.uniforms.strata={value:strata};
    shader.vertexShader='attribute float shelter;varying float aoRock;varying vec3 rockPos;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n rockPos=position;aoRock=shelter;');
    shader.fragmentShader='uniform sampler2D strata;varying float aoRock;varying vec3 rockPos;\n'+shader.fragmentShader.replace(
      '#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec3 wp=rockPos;
        vec3 wn=inverseTransformDirection(normal,viewMatrix);
        vec3 weights=pow(abs(wn),vec3(3.));
        weights/=max(dot(weights,vec3(1.)),.001);
        vec2 faceA=vec2(wp.z+.23*wp.y,wp.y-.41*wp.z);
        vec2 faceB=vec2(wp.x-.32*wp.y,wp.y+.27*wp.x);
        vec3 bed=texture2D(strata,faceA*vec2(.19,.084)).rgb*weights.x
                +texture2D(strata,wp.xz*.12).rgb*weights.y
                +texture2D(strata,faceB*vec2(.2,.074)).rgb*weights.z;
        vec3 grain=texture2D(strata,vec2(wp.x+wp.z,wp.y+.2*wp.x-.33*wp.z)*.76+bed.r*.13).rgb;
        float crack=smoothstep(.27,.65,bed.g*.82+grain.g*.18);
        float relief=bed.r*.11+crack*.064+grain.r*.023;
        vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
        vec3 S=cross(dy,normal),Tn=cross(normal,dx);
        float det=dot(dx,S);
        vec3 grad=sign(det)*(dFdx(relief)*S+dFdy(relief)*Tn);
        vec3 roughN=normalize(max(abs(det),.0000001)*normal-grad);
        float slope=inverseTransformDirection(roughN,viewMatrix).y;
        float cold=smoothstep(1.25,8.5,wp.y+bed.r*2.7);
        float frost=.57*wn.y+.43*slope+.35*(bed.g-.5)+.28*(grain.r-.5);
        float snow=smoothstep(.74,.87,frost+cold*.38)*smoothstep(.15,2.4,wp.y);
        normal=normalize(mix(roughN,normal,snow*.65));
        vec3 basalt=mix(vec3(.006,.006,.02),vec3(.072,.081,.155),crack*grain.r);
        vec3 ice=mix(vec3(.22,.31,.52),vec3(.78,.89,1.),cold)*(.64+.54*grain.r);
        diffuseColor.rgb=mix(basalt,ice,snow)*aoRock;
      `);
  };

  function elevation(x,z,side,bank){
    let ridges=0;
    for(let f=.065,amp=1;f<3;f*=2.12,amp*=.47)
      ridges+=amp*(1-Math.abs(2*noise(x*f+side*7,z*f)-1));
    const base=Math.min(16,Math.max(0,bank)*.92)*(.17+ridges*.84)-.55;
    const blend=T.MathUtils.smoothstep(bank,3.98,9);
    if(!blend)return base;
    const along=side?z:x;
    const warp=2.4*noise(along*.11,bank*.17);
    let folds=0;
    for(let f=.18,amp=1;f<4;f*=2.13,amp*=.46){
      const v=noise((along+warp+bank*.29)*f,bank*f*.53+side*13);
      folds+=amp*(.5-Math.abs(2*v-1));
    }
    return base+blend*(folds*2.75+(side?0:1.55));
  }
  for(const side of [-1,1,0]){
    const across=side?(compact?54:168):(compact?84:230);
    const depth=side?(compact?156:495):(compact?48:132);
    const geo=new T.PlaneGeometry(1,1,across,depth);
    const pos=geo.attributes.position;
    const shade=new Float32Array(pos.count);
    for(let j=0;j<=depth;j++)for(let i=0;i<=across;i++){
      const index=j*(across+1)+i;
      const z=side?-76+112*j/depth:-76+39*j/depth;
      const bank=side?((side>0?i:across-i)/across)*35-1:-z-38;
      const x=side?side*(bank+4.9+2.4*Math.sin(z*.36+side)+.028*Math.max(0,-z)):74*(i/across-.5);
      pos.setXYZ(index,x,elevation(x,z,side,bank),z);
    }
    // Concavity at three scales darkens cracks without a screen-space blur.
    const stride=across+1;
    for(let j=0;j<=depth;j++)for(let i=0;i<=across;i++){
      const k=j*stride+i;
      let cavity=0;
      for(const r of [1,4,10]){
        if(i<r||j<r||i+r>across||j+r>depth)continue;
        const avg=(pos.getY(k-r)+pos.getY(k+r)+pos.getY(k-r*stride)+pos.getY(k+r*stride))*.25;
        cavity+=Math.max(0,avg-pos.getY(k))/r;
      }
      shade[k]=.26+.74*Math.exp(-2.8*cavity);
    }
    geo.setAttribute('shelter',new T.BufferAttribute(shade,1));
    geo.computeVertexNormals();
    scene.add(new T.Mesh(geo,stone));
  }

  // Three silhouettes at each LOD. Boughs have a dark underside and a separate snowy ridge.
  function spruce(seed,near){
    const verts=[],colors=[];
    const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
    function face(a,b,c,tint){
      verts.push(...a,...b,...c);
      colors.push(...tint,...tint,...tint);
    }
    const bark=[.021,.013,.024],shade=[.009,.017,.041];
    for(let i=0;i<6;i++){
      const base=a=>[.014*Math.cos(a),-.09,.014*Math.sin(a)];
      face(base(i*Math.PI/3),base((i+1)*Math.PI/3),[0,1.05,0],bark);
    }
    const rows=near?12:9;
    for(let row=0;row<rows;row++){
      const u=row/rows, count=near?8:6;
      for(let j=0;j<count;j++){
        const a=2*Math.PI*j/count+row*2.39+rnd()*.4;
        const x=Math.cos(a),z=Math.sin(a);
        const y=.28+u*.79+rnd()*.046;
        const r=(.17+rnd()*.072)*Math.pow(1-u,.69);
        const drop=r*(.55+rnd()*.35);
        const point=(k,w,lift)=>[r*(x*k-z*w),y-drop*k+lift*r,r*(z*k+x*w)];
        const light=.23+.47*rnd();
        const ice=[light*.67,light*.8,light],blue=[light*.28,light*.38,light*.6];
        const root=point(0,0,0),tip=point(1,0,.045);
        for(const sign of [-1,1]){
          const side=point(.49,.39*sign,-.24);
          face(root,side,tip,shade);
          face(root,point(.46,.29*sign,-.08),tip,sign>0?blue:ice);
          if(!near)continue;
          for(let k=0;k<4;k++){
            const t=k*.17+.1;
            const w=sign*(.39-.3*t)*(.77+rnd()*.4);
            const toe=point(t+.34,w,-.31*rnd()-.15);
            face(point(t,0,.02),toe,point(t+.29,0,0),shade);
            face(point(t,0,.06),point(t+.31,w*.88,-.14),point(t+.25,.03*sign,.03),k%2?blue:ice);
          }
        }
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geo.computeVertexNormals();
    return geo;
  }
  const firMaterial=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.93});
  const tree=new T.Object3D();
  const stands=Array.from({length:6},()=>[]);
  for(const sign of [-1,1]){
    for(let i=0;i<(compact?95:280);i++){
      const z=30-69*noise(i*8.1,sign*27);
      const offset=.68+noise(i*13.97,sign*12)*3.25;
      const x=sign*(4.9+2.4*Math.sin(z*.36+sign)+.028*Math.max(0,-z)+offset);
      const ground=elevation(x,z,sign,offset);
      if(ground<.06)continue;
      const h=.68+2.07*noise(i*22.2,17*sign);
      tree.scale.set(h*(.8+.28*noise(i,5)),h,h);
      tree.rotation.set(.036*Math.sin(i),i*2.39,.045*Math.cos(i));
      tree.position.set(x,ground-.08,z);
      tree.updateMatrix();
      stands[i%3+(z<-10?3:0)].push(tree.matrix.clone());
    }
  }
  stands.forEach((list,i)=>{
    const grove=new T.InstancedMesh(spruce(41+i,!compact&&i<3),firMaterial,list.length);
    list.forEach((matrix,j)=>grove.setMatrixAt(j,matrix));
    scene.add(grove);
  });

  // Planar reflections with wind-driven ripples in world coordinates.
  const water=new Reflector(new T.PlaneGeometry(112,132),{
    textureWidth:compact?192:1024,textureHeight:compact?256:640,clipBias:.003
  });
  water.rotation.x=-Math.PI/2;
  water.position.z=-22;
  water.material.uniforms.tide=clock;
  water.material.uniforms.moonX=moonX;
  water.material.vertexShader=`
    uniform mat4 textureMatrix;
    varying vec4 projected;
    varying vec3 world;
    void main(){
      projected=textureMatrix*vec4(position,1.);
      world=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`;
  water.material.fragmentShader=`
    uniform sampler2D tDiffuse;
    uniform float tide,moonX;
    varying vec4 projected;
    varying vec3 world;
    vec2 wave(vec2 p,vec2 dir,float k,float speed){
      float phase=dot(p,dir)*k+tide*speed;
      return dir*cos(phase+sin(phase*.42)*.65);
    }
    void main(){
      vec3 eye=normalize(cameraPosition-world);
      float dist=length(cameraPosition-world);
      vec2 p=world.xz;
      p+=.065*vec2(sin(p.y*1.6+tide*.37),cos(p.x*1.73+tide*.42));
      vec2 swell=wave(p,vec2(.21,.98),3.7,1.2)*.34+
        wave(p,vec2(-.57,.82),6.1,-1.47)*.23;
      vec2 ripple=wave(p,vec2(.12,.99),13.1,2.1)*.21+
        wave(p,vec2(-.26,.96),21.3,-2.5)*.16+
        wave(p,vec2(.68,.73),29.5,2.9)*.08;
      vec2 slope=swell+ripple*(1.-smoothstep(8.,26.,dist));
      vec3 N=normalize(vec3(slope.x*.11,1.,slope.y*.105));
      float fresnel=.14+.86*pow(1.-clamp(dot(N,eye),0.,1.),3.);
      vec2 uv=projected.xy/projected.w;
      uv+=slope*vec2(.018,.049)*min(1.,9./dist);
      vec3 reflected=texture2D(tDiffuse,uv).rgb*.6;
      vec2 blur=vec2(.0006,.0025);
      reflected+=.2*(texture2D(tDiffuse,uv+blur).rgb+texture2D(tDiffuse,uv-blur).rgb);
      vec3 deep=vec3(.003,.009,.039)+vec3(.007,.009,.024)*slope.y;
      vec3 color=mix(deep,reflected*vec3(.7,.82,.99),fresnel);
      vec3 L=normalize(vec3(moonX,.315,-1.));
      float glint=max(dot(reflect(-L,N),eye),0.);
      color+=vec3(.64,.75,1.)*(pow(glint,740.)*.88+pow(glint,65.)*.095);
      color=mix(color,vec3(.12,.079,.215),smoothstep(16.,54.,dist)*.76);
      gl_FragColor=vec4(color,1.);
    }`;
  scene.add(water);
  // Integrate a moving density field along each viewing ray.
  const mist=new T.Mesh(new T.PlaneGeometry(74,32),new T.ShaderMaterial({
    uniforms:{time:clock},transparent:true,depthWrite:false,
    vertexShader:`varying vec3 wp;void main(){wp=(modelMatrix*vec4(position,1.)).xyz;
      gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.);}`,
    fragmentShader:`uniform float time;varying vec3 wp;
      float hash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
      float n(vec3 p){
        vec3 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
        vec2 a=vec2(0,1);
        return mix(mix(mix(hash(i),hash(i+a.yxx),u.x),mix(hash(i+a.xyx),hash(i+a.yyx),u.x),u.y),
          mix(mix(hash(i+a.xxy),hash(i+a.yxy),u.x),mix(hash(i+a.xyy),hash(i+1.),u.x),u.y),u.z);
      }
      void main(){
        vec3 ray=normalize(wp-cameraPosition);float alpha=0.;
        for(int i=0;i<10;i++){
          vec3 p=cameraPosition+ray*(5.+float(i)*2.65);
          float d=exp(-abs(p.y-1.6)*.86);
          vec3 q=p*vec3(.24,.62,.18)+vec3(time*.065,0.,0.);
          alpha+=(1.-alpha)*d*smoothstep(.22,.91,n(q)+.22*n(q*2.7))*.32;
        }
        gl_FragColor=vec4(.26,.17,.48,alpha*.71*smoothstep(-.08,1.3,wp.y));
      }`
  }));
  mist.position.set(0,2,-3);mist.renderOrder=1;scene.add(mist);
  // Cache the opaque landscape on phones and draw camera-space effects separately.
  let composer,bloom={strength:0},cache,overlay,dirty=true;
  if(compact){
    cache=new T.WebGLRenderTarget(1,1);
    overlay=new T.Scene();
    overlay.background=cache.texture;
    overlay.add(camera);
    mist.material.fragmentShader=mist.material.fragmentShader.replace('i<10','i<3').replace('2.65','7.0').replace('*.32;','*.65;');
    for(const obj of [sky,water,mist]){
      if(obj)obj.material.fragmentShader=obj.material.fragmentShader.replace(/}\s*$/, '\n#include <colorspace_fragment>\n}');
    }
  }else{
  composer=new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene,camera));
  bloom=new UnrealBloomPass(new T.Vector2(1,1),.54,.48,.78);
  composer.addPass(bloom);
  composer.addPass(new ShaderPass({
    uniforms:{tDiffuse:{value:null}},
    vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 v;uniform sampler2D tDiffuse;void main(){vec4 c=texture2D(tDiffuse,v);c.rgb*=1.-.78*smoothstep(.21,.72,length(v-.5));gl_FragColor=c;}'
  }));
  composer.addPass(new OutputPass());
  }

  const flakes=compact?950:4400;
  const points=new Float32Array(flakes*3);
  for(let i=0;i<points.length;i+=3){
    points[i]=(Math.random()-.5)*38;
    points[i+1]=(Math.random()-.5)*20;
    points[i+2]=-1.1-Math.random()*31;
  }
  const particles=new T.BufferGeometry();
  particles.setAttribute('position',new T.BufferAttribute(points,3));
  const snowMaterial=new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{time:clock,mouse:{value:new T.Vector2(10,10)},bass:{value:0},pixel:{value:1}},
    vertexShader:`uniform float time,bass,pixel;uniform vec2 mouse;varying float intensity;
    void main(){
      vec3 p=position;
      float seed=fract(abs(p.x)*33.51);
      p.z=-1.-mod(-p.z+time*(.8+seed),31.);
      p.y=mod(p.y-time*(.46+seed*.52)+10.,20.)-10.;
      p.x+=.45*sin(time+seed*15.+p.y);
      vec4 clip=projectionMatrix*modelViewMatrix*vec4(p,1.);
      vec2 delta=clip.xy/clip.w-mouse;
      float force=exp(-dot(delta,delta)*24.);
      clip.xy+=delta*(2.+bass)*force*clip.w;
      gl_Position=clip;
      gl_PointSize=clamp(pixel*(13.+seed*21.)*(1.+bass*.85)/clip.w,1.,14.);
      intensity=(.35+.65*seed)*(1.+bass)*smoothstep(1.,3.,clip.w)*(1.-smoothstep(17.,31.,clip.w));
    }`,
    fragmentShader:`varying float intensity;void main(){
      float r=length(gl_PointCoord-.5);
      gl_FragColor=vec4(.71,.81,1.,intensity*(1.-smoothstep(.07,.5,r)));
    }`
  });
  const snow=new T.Points(particles,snowMaterial);
  snow.frustumCulled=false;snow.renderOrder=2;camera.add(snow);

  const pivot=new T.Group(),medal=new T.Group();
  camera.add(pivot);pivot.add(medal);
  const silver=new T.MeshStandardMaterial({color:0xcad3ff,metalness:.68,roughness:.24,emissive:0x372e59});
  const neon=new T.MeshBasicMaterial({color:new T.Color(1.34,.4,2.7)});
  function mesh(parent,geo,mat,x=0,y=0,z=0){
    const object=new T.Mesh(geo,mat);
    object.position.set(x,y,z);parent.add(object);return object;
  }
  const link=new T.TorusGeometry(.026,.006,6,14);
  const chain=[];
  for(let i=0;i<30;i++){
    const ring=mesh(pivot,link,silver);
    ring.scale.y=1.6;ring.rotation.y=i%2?1.13:.22;chain.push(ring);
  }
  mesh(medal,new T.CylinderGeometry(.397,.397,.076,96),silver).rotation.x=Math.PI/2;
  for(const [r,w,material] of [[.391,.016,silver],[.363,.006,neon],[.437,.003,silver]])
    mesh(medal,new T.TorusGeometry(r,w,10,112),material,0,0,.043);
  mesh(medal,new T.OctahedronGeometry(.049),neon,0,-.46,0).scale.y=1.6;
  const portrait=await new T.TextureLoader().loadAsync(location.protocol==='file:'?window.avatarURL:'media/avatar.jpg');
  portrait.colorSpace=T.SRGBColorSpace;
  mesh(medal,new T.CircleGeometry(.358,96),new T.MeshBasicMaterial({map:portrait}),0,0,.044);
  const handle=$('#pendant');
  handle.classList.add('ready');
  let angle=0, speed=reduced?0:1.04, grab=null, length=1.36;
  handle.onpointerdown=e=>{
    handle.setPointerCapture(e.pointerId);
    grab={x:e.clientX,angle,t:e.timeStamp};speed=0;
  };
  handle.onpointermove=e=>{
    if(!grab)return;
    const next=clamp(grab.angle+(e.clientX-grab.x)/(innerHeight*.32),-.95,.95);
    speed=clamp((next-angle)*1000/Math.max(9,e.timeStamp-grab.t),-4,4);
    angle=next;grab.t=e.timeStamp;
  };
  handle.onlostpointercapture=e=>{
    if(grab&&e.timeStamp-grab.t>90)speed=0;
    grab=null;
  };
  handle.onclick=e=>{if(!e.detail||Math.abs(angle)<.025)speed=1.85};
  function resize(){
    const w=innerWidth,h=innerHeight;
    moonX.value=w/h<=1 || (w<=760 && h>560) ? .135 : .028;
    camera.aspect=w/h;camera.updateProjectionMatrix();
    const ratio=compact?Math.min(1,Math.sqrt(340000/(w*h))):Math.min(devicePixelRatio,1.5,Math.sqrt(1750000/(w*h)));
    renderer.setPixelRatio(ratio);renderer.setSize(w,h);
    if(compact){
      cache.setSize(Math.round(w*ratio),Math.round(h*ratio));
      dirty=true;
    }else{composer.setPixelRatio(ratio);composer.setSize(w,h);}
    snowMaterial.uniforms.pixel.value=ratio;
    const unit=2*Math.tan(camera.fov*Math.PI/360)*4;
    pivot.position.set(0,unit*.527,-4);
    length=unit*.342;
    medal.position.y=-length;
    medal.scale.setScalar(Math.min(1,1.14*w/h));
    chain.forEach((ring,i)=>ring.position.y=-(length-.4*medal.scale.x)*(i+.5)/chain.length);
    handle.style.width=handle.style.height=(.86*medal.scale.x*h/unit)+'px';
  }
  addEventListener('resize',resize);resize();
  portraitRig(T).catch(error=>console.warn(error));
  const timer=new T.Clock();
  // Timed camera path and a spiral of sparks around the falling pendant.
  const path=new T.CatmullRomCurve3([
    new T.Vector3(-1.6,7.3,32),new T.Vector3(-1.1,3.8,26),
    new T.Vector3(.58,.82,21),new T.Vector3(1.05,1.52,17),
    new T.Vector3(-.25,2.7,14),new T.Vector3(0,3.2,11)
  ]);
  const sparks=new Float32Array(780*3);
  for(let i=0;i<sparks.length;i++)sparks[i]=Math.random();
  const sparkGeo=new T.BufferGeometry();
  sparkGeo.setAttribute('position',new T.BufferAttribute(sparks,3));
  const swirl=new T.Points(sparkGeo,new T.ShaderMaterial({
    uniforms:{age:{value:0}},transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`uniform float age;
      varying float fade;
      void main(){
        float q=position.x;
        float a=q*6.283185+age*(1.9+position.y*.7);
        float outwards=smoothstep(8.15,9.7,age);
        float r=.56+position.y*.41+(1.-smoothstep(3.,5.8,age))*3.5+outwards*(2.+q*3.);
        vec3 p=vec3(cos(a)*r,sin(a)*r*(.2+.65*position.z),sin(a)*.48);
        p.y+=p.x*(position.z-.5)*.8;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        gl_PointSize=1.+position.z*3.;
        fade=smoothstep(2.9,4.4,age)*(1.-smoothstep(8.2,9.65,age))*(.4+q*.5);
      }`,
    fragmentShader:`varying float fade;void main(){
      gl_FragColor=vec4(.75,.57,1.5,fade*(1.-smoothstep(.0,.5,length(gl_PointCoord-.5))));
    }`
  }));
  swirl.frustumCulled=false;swirl.renderOrder=3;medal.add(swirl);
  const smooth=(x,a,b)=>T.MathUtils.smoothstep(x,a,b);
  // A crosswind carries loose powder up from the water towards the lens.
  const driftGeo=new T.BufferGeometry();
  const seeds=Float32Array.from({length:(compact?420:3100)*3},()=>Math.random());
  driftGeo.setAttribute('position',new T.BufferAttribute(seeds,3));
  const drift=new T.Points(driftGeo,new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{age:{value:0},aspect:{value:1},scale:{value:1}},
    vertexShader:`
      uniform float age,aspect,scale;
      varying float opacity;
      varying float blur;
      void main(){
        float life=clamp((age-6.64-position.z*1.35)/1.98,0.,1.);
        float phase=position.x*6.283;
        float z=mix(6.6,.38,life*(.64+.35*position.x));
        float x=-1.24+position.x*1.62+life*(1.46+position.y);
        float y=-.52+position.y*.23+life*(.55+position.y*.66)
          +.13*sin(phase+life*6.)*sin(life*3.14159);
        vec3 p=vec3(x*aspect*z,y*z,-z);
        gl_Position=projectionMatrix*vec4(p,1.);
        blur=1.-smoothstep(.6,2.1,z);
        gl_PointSize=clamp(scale*(3.+position.y*10.)/z,1.,48.);
        opacity=smoothstep(.01,.27,life)*(1.-smoothstep(.58,1.,life));
      }`,
    fragmentShader:`
      varying float opacity,blur;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float r=length(vec2(dot(p,vec2(.65,-.32)),dot(p,vec2(.9,1.8))));
        float a=1.-smoothstep(.02,.38,mix(r,length(p),blur));
        gl_FragColor=vec4(.55,.73,1.,opacity*a*(.84-.5*blur));
      }`
  }));
  drift.frustumCulled=false;drift.renderOrder=5;camera.add(drift);
  const wind=makeWind();
  function fly(t){
    const u=smooth(t,0,8.35);
    path.getPoint(u,camera.position);
    camera.position.z+=(innerWidth<740?4:0)*u;
    camera.rotation.set(-.31*(1-smooth(t,0,3.4))+.09*Math.sin(u*Math.PI),
      -.065*Math.sin(u*2*Math.PI),.052*Math.sin(u*2*Math.PI));
    const drop=Math.max(0,t-3.52);
    const bounce=Math.exp(-1.85*drop)*(Math.cos(4.55*drop)+.406*Math.sin(4.55*drop));
    pivot.position.y=2.148+2.52*bounce;
    pivot.position.z=-4+1.12*(smooth(t,3.4,6)-smooth(t,6.95,8.35));
    pivot.rotation.z=.49*Math.exp(-.59*drop)*Math.cos(2.75*drop);
    medal.rotation.y=2*Math.PI*(1-smooth(t,3.5,5.64));
    pivot.visible=t>3.5;
    swirl.material.uniforms.age.value=t;
    const pulse=Math.exp(-Math.abs(t-4.25)*4);
    bloom.strength=.52+pulse*.78;
    rim.intensity=185+220*pulse;
    $('#progress').style.transform='scaleX('+t/10+')';
    $('#introTitle').style.opacity=smooth(t,5.15,6.6)*(1-smooth(t,7.45,8.32));
    $('#introTitle').style.letterSpacing=(.38-.26*smooth(t,5,7)+.24*smooth(t,8,9.5))+'em';
    if(!reduced && t>6.6)wind(t);
    intro.style.setProperty('--veil',1-smooth(t,0,1.3));
    if(t>=8.34 && !document.body.classList.contains('poster')){
      document.body.classList.add('poster');
    }
  }

  let elapsed=0,lastPaint=-100;
  function tick(){
    requestAnimationFrame(tick);
    if(compact){
      const stamp=performance.now();
      if(stamp-lastPaint<(scrollY>innerHeight?60:31))return;
      lastPaint=stamp;
    }
    const dt=Math.min(.055,timer.getDelta());
    if(document.hidden)return;
    const now=performance.now();
    if(state.locked&&state.started===null){
      state.started=now;
      clearTimeout(watchdog);
    }
    const age=state.locked?(now-state.started)/1000:10;
    if(state.locked&&age>=10)finish();
    elapsed+=dt;
    clock.value=reduced?0:elapsed;
    const scroll=clamp(scrollY/innerHeight,0,1.2);
    const mx=!compact&&pointer.active?pointer.x:0,my=!compact&&pointer.active?pointer.y:0;
    camera.position.x=damp(camera.position.x,reduced?0:mx*1.14,3,dt);
    camera.position.y=3.2+(compact?0:state.progress*.8)+(reduced?0:my*.23);
    camera.position.z=(innerWidth<740?15:11)-(compact?0:state.progress*12);
    camera.rotation.y=-camera.position.x*.021;
    if(!grab){
      speed+=(-7.3*Math.sin(angle)-2.4*angle-1.42*speed)*dt;
      angle+=speed*dt;
      if(Math.abs(angle)>1.08){angle=Math.sign(angle)*1.08;speed*=-.35}
    }
    const narrow=(innerWidth<=760 && innerHeight>560)||innerWidth<=innerHeight;
    const anchor=narrow?.205:.295;
    const depth=state.locked?smooth(age,6.85,8.35):1;
    const shift=(anchor-.5)*depth;
    pivot.position.x=4.0762*camera.aspect*shift;
    pivot.visible=scroll<.72;
    pivot.position.y=(.527+scroll)*4.0762;
    if(narrow){
      const limit=Math.asin(Math.min(.9,.128*camera.aspect/.342));
      if(Math.abs(angle)>limit){angle=Math.sign(angle)*limit;speed*= -.28}
    }
    pivot.rotation.z=angle;
    chain.forEach((ring,i)=>ring.visible=(state.locked&&age<8.34)||i>=Math.ceil(((innerWidth<740?68:90)/innerHeight+(narrow?.11:.027))*chain.length/(.342-.098*medal.scale.x)));
    medal.rotation.y=angle*.38+mx*.15;
    handle.style.left=(innerWidth*(.5+shift)+Math.sin(angle)*.342*innerHeight)+'px';
    handle.style.top=((.342*Math.cos(angle)-.027)*innerHeight)+'px';
    snow.visible=state.snow!==0;
    particles.setDrawRange(0,state.snow===1?Math.floor(flakes*.58):flakes);
    snowMaterial.uniforms.mouse.value.set(pointer.active?mx:10,pointer.active?my:10);
    snowMaterial.uniforms.bass.value=state.bass;
    bloom.strength=.46+.36*state.bass;
    rim.intensity=175+state.bass*85;
    drift.visible=state.locked&&!reduced&&age>6.64;
    if(drift.visible){
      drift.material.uniforms.age.value=age;
      drift.material.uniforms.aspect.value=camera.aspect;
      drift.material.uniforms.scale.value=renderer.getPixelRatio();
    }
    swirl.visible=state.locked;
    if(state.locked){
      fly(age);angle=pivot.rotation.z;speed=0;
      snowMaterial.uniforms.mouse.value.set(10,10);
      snowMaterial.uniforms.bass.value=.72*(1-smooth(age,2.4,5.2));
    }else{
      pivot.position.z=-4;
      camera.rotation.x=camera.rotation.z=0;
    }
    if(narrow && (!state.locked || age>=8.34)){
      pivot.position.y+=.34;
      handle.style.top=((.342*Math.cos(angle)-.11)*innerHeight)+'px';
    }
    sky.position.copy(camera.position);
    mist.position.z=camera.position.z-4.1;
    if(!compact)composer.render();
    else{
      if(state.locked||dirty){
        camera.updateMatrixWorld();
        renderer.setRenderTarget(cache);
        renderer.render(scene,camera);
        renderer.setRenderTarget(null);
        dirty=state.locked;
      }
      renderer.render(overlay,camera);
    }
  }
  tick();
}

// Foreground snow crosses the interface. Use the same timeline on replay and skip.
function makeWind(){
  const layer=document.createElement('div');
  layer.className='wind';
  layer.setAttribute('aria-hidden','true');
  intro.prepend(layer);
  const flakes=Array.from({length:mobileMode?26:150},(_,i)=>{
    const node=document.createElement('i');
    layer.append(node);
    const depth=Math.random();
    node.style.width=(2+depth**3*16)+'px';
    node.style.filter='blur('+(depth**4*4)+'px)';
    return {node,depth,phase:i*2.39,start:Math.random()*.93,level:Math.random()*124};
  });
  return t=>{
    const u=clamp((t-6.6)/3.4,0,1);
    intro.style.setProperty('--wind',Math.sin(Math.PI*u)**2);
    layer.style.setProperty('--front',(-110+215*u)+'%');
    for(const f of flakes){
      const v=clamp((t-6.6-f.start)/(2.45-.79*f.depth),0,1);
      const x=-14+130*v+6*Math.sin(f.phase+v*5);
      const y=f.level-37*v+9*Math.sin(f.phase+v*6);
      f.node.style.transform='translate3d('+x+'vw,'+y+'vh,0) rotate(-23deg)';
      f.node.style.opacity=Math.sin(v*Math.PI)**.7*(.94-.46*f.depth);
    }
  };
}
const intro=$('#intro'),score=$('#score'),audio=$('audio[loop]');
let lenis,fadeTimeout,watchdog;
function finish(){
  if(!state.locked)return;
  state.locked=false;
  clearTimeout(watchdog);
  intro.classList.add('fade');
  score.pause();
  audio.volume=.3;
  lenis?.start();
  document.body.classList.remove('locked','poster');
  fadeTimeout=setTimeout(()=>{intro.hidden=true},720);
}
function play(user){
  clearTimeout(fadeTimeout);
  clearTimeout(watchdog);
  state.locked=true;
  state.started=null;
  lenis?.stop();
  document.body.classList.add('locked');
  intro.hidden=false;intro.classList.remove('fade');
  intro.style.setProperty('--wind',0);
  intro.style.setProperty('--veil',1);
  $('#progress').style.transform='scaleX(0)';
  $('#introTitle').style.opacity=0;
  audio.volume=.025;score.currentTime=0;
  $('#unmute').textContent=user?'Выключить звук':'Включить звук';
  if(user)score.play().catch(()=>$('#unmute').textContent='Включить звук');
  watchdog=setTimeout(finish,23000);
}
$('#unmute').onclick=()=>{
  if(score.paused){
    score.currentTime=state.started===null?0:Math.min(9.99,(performance.now()-state.started)/1000);
    score.play().catch(()=>$('#unmute').textContent='Включить звук');
    $('#unmute').textContent='Выключить звук';
  }else{
    score.pause();$('#unmute').textContent='Включить звук';
  }
};
$('#skip').onclick=finish;
$('#replay').onclick=()=>play(true);
addEventListener('keydown',e=>{if(e.key==='Escape')finish()});
if(!reduced&&!location.hash&&!mobileMode)play(false);
let ctx,analyser,data;
$('#music').onclick=async()=>{
  if(!audio.paused){audio.pause();$('#music').setAttribute('aria-pressed','false');return}
  if(!ctx){
    ctx=new AudioContext();
    analyser=ctx.createAnalyser();
    analyser.fftSize=2048;
    data=new Uint8Array(analyser.frequencyBinCount);
    const source=ctx.createMediaElementSource(audio);
    source.connect(analyser);analyser.connect(ctx.destination);
    function listen(){
      analyser.getByteFrequencyData(data);
      const n=Math.floor(160*analyser.fftSize/ctx.sampleRate);
      let total=0;
      for(let i=1;i<=n;i++)total+=data[i];
      state.bass=damp(state.bass,(total/n/255)**2,12,.016);
      requestAnimationFrame(listen);
    }
    listen();
  }
  await ctx.resume();audio.volume=.3;
  await audio.play();$('#music').setAttribute('aria-pressed','true');
};
$('#snow').onclick=()=>{
  state.snow=(state.snow+1)%3;
  $('#snow').textContent=['Без снега','Снег　✳','Метель　✳'][state.snow];
};
document.querySelectorAll('a[href^="https"]').forEach(a=>{a.target='_blank';a.rel='noopener'});
const commands=[
  '.away 2h Я в дороге\n↳ Автоответчик включён на 2 часа.',
  '.stats\n↳ За неделю в чате 128 сообщений.',
  '.timer 5m\n↳ Таймер запущен на 5 минут.'
];
const terminal=$('#terminal');
const output=$('#output');
const keys=[...document.querySelectorAll('.commands button')];
let active=-1, frameId, cycleId, hovering=false, manual=false;
function demo(index,selected=false){
  cancelAnimationFrame(frameId);
  clearTimeout(cycleId);
  active=index;
  manual=selected;
  keys.forEach((key,i)=>key.setAttribute('aria-pressed',String(i===index)));
  const text=commands[index];
  const start=performance.now();
  let shown=0;
  function paint(){
    const count=reduced?text.length:Math.min(text.length,1+Math.floor((performance.now()-start)/24));
    if(count!==shown){
      output.textContent=text.slice(0,count);
      shown=count;
    }
    if(count<text.length)frameId=requestAnimationFrame(paint);
    else if(hovering&&!manual&&!reduced)cycleId=setTimeout(()=>demo((index+1)%commands.length),3200);
  }
  paint();
}
terminal.onpointerenter=e=>{
  if(e.pointerType==='touch')return;
  hovering=true;
  if(active<0)demo(0);
  else if(!manual&&!reduced&&output.textContent===commands[active]){
    clearTimeout(cycleId);
    cycleId=setTimeout(()=>demo((active+1)%commands.length),3200);
  }
};
terminal.onpointerleave=()=>{
  hovering=false;
  clearTimeout(cycleId);
};
terminal.onfocus=()=>{if(active<0)demo(0)};
keys.forEach((key,i)=>key.onclick=()=>demo(i,true));
addEventListener('pointermove',e=>{
  pointer.x=2*e.clientX/innerWidth-1;pointer.y=1-2*e.clientY/innerHeight;pointer.active=true;
});
document.documentElement.onpointerleave=()=>pointer.active=false;
addEventListener('scroll',()=>state.progress=scrollY/Math.max(1,document.body.scrollHeight-innerHeight),{passive:true});
if(window.gsap && window.ScrollTrigger && !reduced){
  gsap.registerPlugin(ScrollTrigger);
  if(window.Lenis&&!mobileMode){
    lenis=new Lenis({duration:1.13,anchors:true});
    lenis.on('scroll',ScrollTrigger.update);
    gsap.ticker.add(t=>lenis.raf(t*1000));
    if(state.locked)lenis.stop();
    document.querySelectorAll('a[href^="#"]').forEach(a=>a.onclick=e=>{
      e.preventDefault();lenis.scrollTo(a.hash);
    });
  }
  document.querySelectorAll('.page').forEach(page=>{
    gsap.from(page.children,{opacity:0,y:65,duration:1.1,stagger:.13,ease:'power3.out',
      scrollTrigger:{trigger:page,start:'top 82%',once:true}});
  });
  gsap.to('.identity',{opacity:0,y:-80,scrollTrigger:{trigger:'#home',start:'top top',end:'55% top',scrub:true}});
  if(!mobileMode)for(const tile of document.querySelectorAll('.tile')){
    tile.onpointermove=e=>{
      const b=tile.getBoundingClientRect();
      gsap.to(tile,{rotationY:17*((e.clientX-b.left)/b.width-.5),rotationX:17*(.5-(e.clientY-b.top)/b.height),duration:.48,overwrite:true});
    };
    tile.onpointerleave=()=>gsap.to(tile,{rotationX:0,rotationY:0,duration:.85,ease:'elastic.out(1,.6)'});
  }
}
if(!reduced&&matchMedia('(pointer:fine)').matches){
  const trail=Array.from({length:12},(_,i)=>{
    const dot=document.createElement('span');dot.className='spark';
    dot.style.opacity=(1-i/12)**2;dot.style.scale=1-i/14;document.body.append(dot);
    return {dot,x:0,y:0};
  });
  function follow(){
    let x=(1+pointer.x)*innerWidth/2,y=(1-pointer.y)*innerHeight/2;
    trail.forEach((s,i)=>{
      s.x+=(x-s.x)*(i?.38:1);s.y+=(y-s.y)*(i?.38:1);
      s.dot.style.translate=s.x+'px '+s.y+'px';
      s.dot.hidden=!pointer.active;
      x=s.x;y=s.y;
    });
    document.body.classList.toggle('custom',pointer.active);
    requestAnimationFrame(follow);
  }
  follow();
}
createWorld().catch(error=>{
  finish();
  console.warn('3D недоступно',error);
  document.body.classList.add('fallback');
});

