const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('jarvis',Object.freeze({
  request:async (name,value)=>{
    const result=await ipcRenderer.invoke('jarvis:command',name,value);
    if(!result.ok)throw new Error(result.error);
    return result.value;
  },
  audio:(type,payload)=>ipcRenderer.send('jarvis:audio',type,payload),
  subscribe:(callback)=>{
    const receiver=(_event,type,value)=>callback(type,value);
    ipcRenderer.on('jarvis:event',receiver);
    return ()=>ipcRenderer.removeListener('jarvis:event',receiver);
  }
}));
