/* Portrait rig. Coordinates follow the original 1084 x 1451 drawing. */
async function portraitRig(T){
  const image=document.querySelector('img.akane');
  if(reduced)return;
  const texture=await new T.TextureLoader().loadAsync(window.portraitURL||image.src);
  const surface=new T.WebGLRenderer({alpha:true,antialias:!mobileMode,powerPreference:'low-power'});
  const canvas=surface.domElement;
  canvas.className='akane live';
  canvas.setAttribute('role','img');
  canvas.setAttribute('aria-label',image.alt);
  const scene=new T.Scene();
  const camera=new T.OrthographicCamera(-542,542,725.5,-725.5,1,3000);
  camera.position.z=1500;
  const uniforms={
    art:{value:texture},lid:{value:0},breath:{value:0},look:{value:new T.Vector2()},
    locks:{value:new Float32Array(6)},turn:{value:0},light:{value:0}
  };
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`
    varying vec2 st;
    uniform float breath,turn,locks[6];
    void main(){
      st=uv;
      vec2 p=vec2(uv.x,1.-uv.y)*vec2(1084.,1451.);
      vec3 v=position;
      float chest=smoothstep(0.,365.,p.y)*(1.-smoothstep(600.,1360.,p.y));
      float head=1.-smoothstep(412.,655.,p.y);
      v.y+=breath*(3.6*head+6.*chest);
      v.x+=breath*chest*1.6;
      float yaw=turn*head;
      v.x+=yaw*(p.y-462.)*.017;
      v.z+=yaw*(p.x-420.)*.058;
      // Separate weights for the upper flyaways, long tips and lower locks.
      float hair=smoothstep(539.,861.,p.x)*smoothstep(80.,315.,p.y)
        *(1.-smoothstep(843.,1010.,p.y))*
        smoothstep(464.,590.,p.x-.31*max(0.,p.y-384.));
      float band=p.y-.22*(p.x-600.);
      float f=mix(locks[0],locks[1],smoothstep(150.,300.,band));
      f=mix(f,locks[2],smoothstep(310.,437.,band));
      f=mix(f,locks[3],smoothstep(440.,570.,band));
      f=mix(f,locks[4],smoothstep(580.,724.,band));
      f=mix(f,locks[5],smoothstep(740.,910.,band));
      v.y+=hair*f*29.;
      v.x+=hair*(f*6.-5.);
      v.z+=hair*f*40.;
      float fringe=(1.-smoothstep(120.,219.,p.x))*smoothstep(120.,380.,p.y)*(1.-smoothstep(466.,580.,p.y));
      v.x+=fringe*locks[2]*8.;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);
    }`,
    fragmentShader:`
    varying vec2 st;
    uniform sampler2D art;
    uniform float lid,light;
    uniform vec2 look;
    vec3 eye(vec3 rgb,vec2 p,vec2 iris,float radius,float left,float right,
             float topL,float topR,float baseL,float baseR,float arch){
      float u=(p.x-left)/(right-left);
      if(u<0.||u>1.)return rgb;
      float bow=4.*u*(1.-u);
      float upper=mix(topL,topR,u)-arch*bow;
      float lower=mix(baseL,baseR,u)+10.*bow;
      if(p.y<upper-5.||p.y>lower+6.)return rgb;
      float edge=smoothstep(0.,.1,min(u,1.-u));
      float r=distance(p,iris);
      vec2 delta=look*vec2(3.2,1.9)*(1.-smoothstep(radius*.64,radius+1.,r));
      vec3 shifted=texture2D(art,st+vec2(-delta.x,delta.y)/vec2(1084.,1451.)).rgb;
      rgb=mix(rgb,shifted,smoothstep(upper+12.,upper+21.,p.y));
      rgb+=vec3(.16,.33,.51)*exp(-r*r/175.)*light;
      if(lid<.002)return rgb;
      float line=mix(upper+8.,lower-3.,lid);
      float inside=smoothstep(upper-3.,upper+1.,p.y)*(1.-smoothstep(lower+1.,lower+5.,p.y));
      vec3 skin=mix(vec3(.69,.46,.58),vec3(.94,.73,.81),smoothstep(upper,lower,p.y));
      float cover=(1.-smoothstep(line,line+3.,p.y))*smoothstep(.0,.21,lid);
      rgb=mix(rgb,skin,inside*edge*cover);
      float lash=1.-smoothstep(1.7+bow*2.,3.7+bow*2.,abs(p.y-line));
      return mix(rgb,vec3(.095,.062,.157),lash*edge*smoothstep(.03,.24,lid));
    }
    void main(){
      vec4 c=texture2D(art,st);
      vec2 p=vec2(st.x,1.-st.y)*vec2(1084.,1451.);
      if(p.y<378.&&p.y>223.){
        c.rgb=eye(c.rgb,p,vec2(283.,337.),21.,233.,307.,334.,324.,359.,341.,21.);
        c.rgb=eye(c.rgb,p,vec2(412.,281.),29.,345.,460.,291.,258.,310.,283.,31.);
      }
      gl_FragColor=c;
    }`
  });
  const rig=new T.Mesh(new T.PlaneGeometry(1084,1451,58,98),material);
  scene.add(rig);
  const velocity=new Float32Array(6);
  let blinkStart=0,nextBlink=2.8,elapsed=0,previous=0;
  function fit(){
    const scale=Math.min(mobileMode?1.18:2,devicePixelRatio,1250/Math.max(1,canvas.clientHeight));
    surface.setSize(Math.max(1,canvas.clientWidth*scale),Math.max(1,canvas.clientHeight*scale),false);
  }
  function draw(now){
    requestAnimationFrame(draw);
    if(mobileMode&&now-previous<39)return;
    const dt=Math.min(.055,(now-previous)/1000);
    previous=now;
    if(document.hidden||scrollY>innerHeight||state.locked&&!document.body.classList.contains('poster'))return;
    elapsed+=dt;
    const t=elapsed;
    if(t>=nextBlink){blinkStart=t;nextBlink=t+3.1+Math.random()*3.2}
    const age=t-blinkStart;
    const smooth=T.MathUtils.smoothstep;
    uniforms.lid.value=blinkStart?smooth(age,0,.097)*(1-smooth(age,.142,.27)):0;
    uniforms.light.value=.33+.22*Math.sin(t*2.7)+state.bass*.5;
    uniforms.breath.value=Math.sin(t*1.52-.4)+.1*Math.sin(t*3.04);
    const mx=pointer.active?pointer.x:0,my=pointer.active?pointer.y:0;
    uniforms.turn.value=damp(uniforms.turn.value,mx*.7+Math.sin(t*.84)*.34,4,dt);
    uniforms.look.value.lerp(new T.Vector2(mx,-my),1-Math.exp(-9*dt));
    const gust=state.locked?1.24:.55;
    const locks=uniforms.locks.value;
    for(let i=0;i<6;i++){
      const target=gust*(.85*Math.sin(t*2.38-i*.46)+.34*Math.sin(t*4.4+i*.88))+.16*mx;
      velocity[i]+=((target-locks[i])*(51-i*4)-velocity[i]*7)*dt;
      locks[i]+=velocity[i]*dt;
    }
    surface.render(scene,camera);
  }
  image.replaceWith(canvas);
  fit();
  new ResizeObserver(fit).observe(canvas);
  draw(performance.now());
}
