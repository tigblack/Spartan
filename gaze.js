"use strict";
// Draw the same rig while Unity itself downloads. Share the continuous clock
// with SpartanGazePhase in the WebGL bridge, then retire this GL context.
(() => {
  window.spartanStart = performance.now();
  const view = document.getElementById("gaze");
  const controller = new AbortController();
  let frame, stopped = false;
  window.addEventListener("spartan-gaze", () => {
    stopped = true;
    controller.abort();
    cancelAnimationFrame(frame);
    requestAnimationFrame(() => {
      document.getElementById("intro").hidden = true;
      view.remove();
      view.width = view.height = 1;
    });
  }, {once:true});

  async function render() {
    if (!window.DecompressionStream || !window.WebGL2RenderingContext) return;
    const response = await fetch("marble.gz?v=09948",{signal:controller.signal});
    if (!response.ok) throw Error("Unable to load opening sculpture");
    const data = await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    if (stopped) return;
    const gl = view.getContext("webgl2",{alpha:false,antialias:false,powerPreference:"low-power"});
    if (!gl) return;
    const program = gl.createProgram();
    for (const [stage,source] of [[gl.VERTEX_SHADER,gazeVertex],[gl.FRAGMENT_SHADER,gazeFragment]]) {
      const shader = gl.createShader(stage);
      gl.shaderSource(shader,source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program,shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const [vertices,count] = new Uint32Array(data,0,2);
    if (data.byteLength !== 8 + vertices*20 + count*2) throw Error("Invalid chamber mesh");
    const buffer=(target,bytes)=>{
      const b=gl.createBuffer();
      gl.bindBuffer(target,b);
      gl.bufferData(target,bytes,gl.STATIC_DRAW);
      return b;
    };
    const mesh=buffer(gl.ARRAY_BUFFER,new Uint8Array(data,8,20*vertices));
    const faces=buffer(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(data,8+20*vertices,count));
    [[3,gl.SHORT,false,0],[3,gl.BYTE,true,6],[3,gl.UNSIGNED_BYTE,true,9],
     [3,gl.UNSIGNED_BYTE,false,12],[3,gl.UNSIGNED_BYTE,false,15],[2,gl.UNSIGNED_BYTE,true,18]]
      .forEach(([size,type,norm,offset],i)=>{
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i,size,type,norm,20,offset);
      });
    const locate = name=>gl.getUniformLocation(program,name);
    const time=locate("_Motion"),extent=locate("extent"),back=locate("backdrop");
    gl.uniform2f(locate("center"),0,1.50);
    gl.enable(gl.DEPTH_TEST);
    let last=-100;
    function animate(now){
      if(stopped)return;
      frame=requestAnimationFrame(animate);
      if(now-last<30)return;
      last=now;
      const aspect=view.clientWidth/Math.max(1,view.clientHeight);
      const dpr=Math.min(devicePixelRatio,1.6,1600/Math.max(view.clientWidth,view.clientHeight));
      const w=Math.round(view.clientWidth*dpr), h=Math.round(view.clientHeight*dpr);
      if(view.width!==w||view.height!==h){view.width=w;view.height=h;}
      // Mirror GazeArt.Pose for the Unity handover.
      const halfWidth=1.43+.19*Math.max(0,Math.min(1,(aspect-.46)/.36));
      const radius=Math.max(1.57,halfWidth/Math.max(.1,aspect));
      gl.viewport(0,0,w,h);
      gl.uniform2f(extent,aspect*radius,radius);
      const phase=((now-window.spartanStart)%4000)*Math.PI/2000;
      gl.uniform4f(time,phase,Math.sin(phase),Math.cos(phase),.5-.5*Math.cos(phase));
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(back,1);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.uniform1i(back,0);
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0);
      view.style.opacity="1";
    }
    animate(performance.now());
    window.addEventListener("spartan-gaze",()=>{
      gl.deleteBuffer(mesh);
      gl.deleteBuffer(faces);
      gl.deleteProgram(program);
    },{once:true});
  }
  render().catch(error=>{if(!stopped)console.warn("Using the opening still.",error);});
})();
