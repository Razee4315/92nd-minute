// Test-only AudioWorklet. Collection happens on the audio render timeline.
// A busy 3D renderer can delay messages, but cannot overwrite uncollected PCM.
class StereoReader extends AudioWorkletProcessor {
  constructor(){
    super()
    this.samples=new Int16Array(8192)
    this.used=this.square=this.peak=0
    this.start=0
  }
  process(inputs,outputs){
    const [left,right=left]=inputs[0]
    for(let i=0;i<outputs[0][0].length;i++){
      if(!this.used)this.start=currentFrame+i
      const l=left?.[i]??0, r=right?.[i]??0
      this.samples[this.used++]=Math.round(Math.max(-1,Math.min(1,l))*32767)
      this.samples[this.used++]=Math.round(Math.max(-1,Math.min(1,r))*32767)
      this.square+=l*l+r*r
      this.peak=Math.max(this.peak,Math.abs(l),Math.abs(r))
      if(this.used===this.samples.length){
        // postMessage clones the block before we reuse the array.
        this.port.postMessage({pcm:this.samples,start:this.start,rms:Math.sqrt(this.square/this.used),peak:this.peak})
        this.used=this.square=this.peak=0
      }
    }
    return true // The capture branch stays silent. The game keeps its own output.
  }
}
registerProcessor('m92-stereo-reader',StereoReader)
