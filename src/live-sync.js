'use strict';

// Coalesces transport bursts and retries missed events. A busy install never
// runs concurrently with reconciliation; requests made meanwhile are retained.
class LiveSync {
  constructor({core,reconcile,canRun=()=>true,onError=()=>{},delay=250,fallback=20000}) {
    Object.assign(this,{core,reconcile,canRun,onError,delay,fallback});
    this.pending=false;this.running=false;this.stopped=true;this.since=0;this.generation=null;this.lastError='';
  }
  start() {
    if(!this.stopped)return;this.stopped=false;
    this.interval=setInterval(()=>this.request(),this.fallback);this.interval.unref?.();
    this.request();this.pump();
  }
  request() {
    if(this.stopped)return;this.pending=true;
    if(!this.timer&&!this.running){this.timer=setTimeout(()=>{this.timer=null;this.drain();},this.delay);this.timer.unref?.();}
  }
  async drain() {
    if(this.stopped||this.running||!this.pending)return;
    if(!this.canRun()){this.request();return;}
    this.running=true;this.pending=false;
    try{await this.reconcile();this.lastError='';}
    catch(e){if(this.lastError!==e.message){this.lastError=e.message;this.onError(e);}}
    finally{this.running=false;if(this.pending)this.request();}
  }
  async pump() {
    if(this.stopped)return;
    try {
      if(this.core.child&&this.core.deviceId) {
        if(this.generation!==this.core.child){this.generation=this.core.child;this.since=0;this.request();}
        const events=await this.core.api('GET',`/rest/events?since=${this.since}&timeout=2&limit=100`,undefined,5000);
        if(Array.isArray(events))for(const event of events) {
          if(!Number.isSafeInteger(event.id)||event.id<1)continue;
          const gap=this.since>0&&event.id>this.since+1;
          if(event.id>this.since){this.since=event.id;if(gap||/^(DeviceConnected|DeviceDisconnected|PendingDevicesChanged|DeviceRejected|RemoteIndexUpdated|LocalIndexUpdated|StateChanged|FolderErrors|FolderCompletion)$/.test(event.type))this.request();}
        }
      }
    } catch {this.since=0;this.request();}
    if(!this.stopped){this.pumpTimer=setTimeout(()=>this.pump(),this.core.deviceId?100:1500);this.pumpTimer.unref?.();}
  }
  stop(){this.stopped=true;clearInterval(this.interval);clearTimeout(this.timer);clearTimeout(this.pumpTimer);this.timer=null;}
}

// Only committed snapshots reach renderer IPC, even while Profiles temporarily
// contains a clone or a partially populated staging installation.
class CommittedState {
  constructor(){this.revision=0;this.value=null;this.serial='';}
  commit(value){const serial=JSON.stringify(value);if(serial===this.serial)return false;this.serial=serial;this.value=JSON.parse(serial);this.value.stateRevision=++this.revision;return true;}
  get(){return this.value;}
}
class MutationQueue {
  constructor(limit=20){this.limit=limit;this.pending=0;this.tail=Promise.resolve();}
  run(fn){
    if(this.pending>=this.limit)return Promise.reject(new Error('Zu viele Aufträge. Bitte die laufende Aktion kurz abwarten.'));
    this.pending++;
    const job=this.tail.catch(()=>{}).then(fn).finally(()=>{this.pending--;});
    this.tail=job.catch(()=>{});return job;
  }
}
module.exports={LiveSync,CommittedState,MutationQueue};
