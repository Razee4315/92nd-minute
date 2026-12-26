// Test-only AudioWorklet. Collection happens on the audio render timeline.
// A busy 3D renderer can delay messages, but cannot overwrite uncollected PCM.
class StereoReader extends AudioWorkletProcessor {
  constructor(){
    super()
    this.samples=new Int16Array(8192)
    this.used=this.square=this.peak=0
    this.start=0
    this.audible=false
    this.before=this.after=this.voice=0
  }
  process(inputs,outputs){
    const [left,right=left]=inputs[0]
    // The browser can run one disconnected, silent quantum while the
    // worklet graph is starting. Arm on the first non-silent quantum,
    // preserving it whole. Subsequent silences (including mute) are part
    // of the recording and the timeline stays continuous through them.
    if(!this.audible){
      if(!left?.some(Boolean) && !right?.some(Boolean))return true
      this.audible=true
    }
    for(let i=0;i<outputs[0][0].length;i++){
      if(!this.used)this.start=currentFrame+i
      const l=left?.[i]??0, r=right?.[i]??0
      this.samples[this.used++]=Math.round(Math.max(-1,Math.min(1,l))*32767)
      this.samples[this.used++]=Math.round(Math.max(-1,Math.min(1,r))*32767)
      this.square+=l*l+r*r
      // Simultaneous measurements on either side of the music ducking
      // gain. Independent of when a busy page reads AudioParam.value.
      const a=inputs[1][0]?.[i]??0, b=inputs[2][0]?.[i]??0, c=inputs[3][0]?.[i]??0
      this.before+=a*a
      this.after+=b*b
      this.voice+=c*c
      this.peak=Math.max(this.peak,Math.abs(l),Math.abs(r))
      if(this.used===this.samples.length){
        // postMessage clones the block before we reuse the array.
        const music=Math.sqrt(this.before*2/this.used), speech=Math.sqrt(this.voice*2/this.used)
        const ratio=this.before>1e-9?Math.sqrt(this.after/this.before):null
        this.port.postMessage({pcm:this.samples,start:this.start,rms:Math.sqrt(this.square/this.used),peak:this.peak,music,speech,ratio})
        this.before=this.after=this.voice=0
        this.used=this.square=this.peak=0
      }
    }
    return true // The capture branch stays silent. The game keeps its own output.
  }
}
registerProcessor('m92-stereo-reader',StereoReader)
