"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The hero banner's VHS tape effect: a WebGL shader (no library) over the
 * picture, as on the old Undertones home page. It tunes in from TV snow
 * (the picture rolling and tearing as the signal locks on), then carries on
 * with scanlines, a colour fringe, tape noise, a slight line wobble and the
 * odd hard jolt. With motion "settle" it stops after 5 seconds (WCAG 2.2.2);
 * with "forever" it never stops. Decorative only: the picture underneath is
 * what screen readers and search engines get. Visitors who ask for less
 * motion, and browsers without WebGL, see the picture still.
 */

const VERT = `attribute vec2 p;varying vec2 v;void main(){v=(p+1.0)*0.5;gl_Position=vec4(p,0.0,1.0);}`;
// The old site's shader, with the picture cropped to cover the banner (sc, off) as the plain picture is.
const FRAG = `precision mediump float;
uniform sampler2D img;uniform float t;uniform float rows;uniform float roll;uniform float tune;uniform float amt;uniform vec2 sc;uniform vec2 off;varying vec2 v;
float rnd(vec2 c){return fract(sin(dot(c,vec2(12.9898,78.233)))*43758.5453);}
vec4 pic(vec2 uv){return texture2D(img,off+uv*sc);}
void main(){
  vec2 uv=v;
  uv.y=fract(uv.y+fract(tune*tune*tune*3.0));
  uv.x+=tune*(rnd(vec2(floor(uv.y*rows),floor(t*30.0)))-0.5)*0.16;
  float bandY=1.0-fract(t*0.11);
  float band=amt*roll*exp(-pow((uv.y-bandY)*14.0,2.0));
  uv.x+=band*0.018*sin(uv.y*140.0+t*24.0);
  float line=floor(uv.y*rows);
  uv.x+=amt*(rnd(vec2(line,floor(t*24.0)))-0.5)*0.0025;
  float jolt=step(0.97,rnd(vec2(floor(t*6.0),3.0)));
  uv.x+=amt*jolt*(rnd(vec2(floor(uv.y*12.0),floor(t*30.0)))-0.5)*0.06;
  float ca=amt*(0.0018+jolt*0.006)+band*0.008;
  vec3 c=vec3(pic(uv+vec2(ca,0.0)).r,pic(uv).g,pic(uv-vec2(ca,0.0)).b);
  c*=1.0-0.1*amt+0.1*amt*sin(gl_FragCoord.y*3.14159);
  c+=(rnd(v*vec2(t*1.3,t*0.7)+t)-0.5)*0.09*amt;
  c+=band*0.12;
  float snow=rnd(floor(gl_FragCoord.xy/2.0)+fract(t*61.0)*vec2(97.0,13.0));
  c=mix(c,vec3(snow),clamp(tune*1.15,0.0,1.0));
  gl_FragColor=vec4(c,1.0);
}`;

/** Full snow before the picture starts coming through, then the snow clearing, in ms. */
const TUNE_HOLD_MS = 150;
const TUNE_MS = 1100;
/** Strength of the effect once the picture is in (1 = full); the tune-in itself isn't affected. */
const SETTLED_STRENGTH = 0.7;
/** With motion "settle", when the picture stops moving (WCAG 2.2.2: under 5 s). */
const SETTLE_MS = 4900;

export type VhsMotion = "settle" | "forever";

export function HeroVhs({ src, rows, motion }: { src: string; rows: number; motion: VhsMotion }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [off, setOff] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const banner = canvas.closest<HTMLElement>(".c-hero-banner");
    // Shows the plain picture at once when the effect can't run.
    const giveUp = () => {
      banner?.setAttribute("data-vhs", "off");
      setOff(true);
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return giveUp();
    const gl = canvas.getContext("webgl", { premultipliedAlpha: false });
    if (!gl) return giveUp();

    const shader = (type: number, source: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    };
    const program = gl.createProgram()!;
    gl.attachShader(program, shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return giveUp();
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const position = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const uTime = uniform("t");
    const uTune = uniform("tune");
    const uScale = uniform("sc");
    const uOffset = uniform("off");
    gl.uniform1f(uniform("rows"), rows);
    // The old home page had the rolling tracking band off.
    gl.uniform1f(uniform("roll"), 0);
    gl.uniform1f(uniform("amt"), SETTLED_STRENGTH);

    let frameId = 0;
    let disposed = false;
    let onScreen = true;
    let draw: ((now: number) => void) | null = null;
    // Only animate while the banner is on screen and the tab visible.
    const shouldRun = () => onScreen && document.visibilityState === "visible";
    const resume = () => {
      if (draw && !frameId && shouldRun()) frameId = requestAnimationFrame(draw);
    };
    const pause = () => {
      cancelAnimationFrame(frameId);
      frameId = 0;
    };
    const update = () => (shouldRun() ? resume() : pause());
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      update();
    });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", update);

    const image = new Image();
    image.onerror = giveUp;
    image.onload = () => {
      if (disposed) return;
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      } catch {
        // Media served from another origin without CORS can't be drawn: show the plain picture.
        return giveUp();
      }
      for (const [key, value] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, key, value);

      let start: number | null = null;
      const frame = (now: number) => {
        start ??= now;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const width = Math.round(canvas.clientWidth * dpr);
        const height = Math.round(canvas.clientHeight * dpr);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
          gl.viewport(0, 0, width, height);
          // Crop the picture to cover the banner, centred, as object-fit: cover does.
          const ratio = width / height / (image.naturalWidth / image.naturalHeight);
          const scale = ratio > 1 ? [1, 1 / ratio] : [ratio, 1];
          gl.uniform2f(uScale, scale[0], scale[1]);
          gl.uniform2f(uOffset, (1 - scale[0]) / 2, (1 - scale[1]) / 2);
        }
        const elapsed = now - start;
        gl.uniform1f(uTime, elapsed / 1000);
        const p = Math.min(1, Math.max(0, (elapsed - TUNE_HOLD_MS) / TUNE_MS));
        gl.uniform1f(uTune, 1 - p * p * (3 - 2 * p));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        if (motion === "settle" && elapsed >= SETTLE_MS) {
          // The last frame stays: the picture with its scanlines and fringe, still.
          draw = null;
          frameId = 0;
          return;
        }
        frameId = shouldRun() ? requestAnimationFrame(frame) : 0;
      };
      draw = frame;
      banner?.setAttribute("data-vhs", "on");
      resume();
    };
    // Same origin today (/_media); asked for with CORS so media on a CDN later can still be drawn.
    image.crossOrigin = "anonymous";
    image.src = src;
    return () => {
      disposed = true;
      pause();
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [src, rows, motion]);

  if (off) return null;
  return <canvas ref={canvasRef} className="c-hero-banner__vhs" aria-hidden="true" />;
}
