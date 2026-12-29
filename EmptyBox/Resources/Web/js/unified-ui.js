/* Single home/settings owner, reusing existing daily Store and companion services. */
(() => {
  'use strict';
  const $=id=>document.getElementById(id),request=(action,args={})=>IOSBridge.request(action,args);
  const characterIDs={load:'load',zuo:'zj',lin:'lc'},voices={load:'Japanese_IntellectualSenior',zj:'Japanese_SportyStudent',lc:'Japanese_InnocentBoy'};
  const favorites=[['book','书'],['food','食物'],['fruit','水果'],['animal','动物'],['sport','运动'],['weather','天气'],['hobby','无聊时喜欢做'],['wish','愿望']];
  const profile=()=>Store.settings().companionProfile||{};
  let generation=0,lastTest=0;
  function save(){if(IOSBridge.flush()===false)throw new Error('存档尚未成功，请使用提示中的重试，不要退出当前页面');}
  function openRoute(route){save();return request('companion.open',{route}).catch(e=>IOSBridge.toast(e.message));}
  function openChat(cid){return openRoute('chat-'+(characterIDs[cid]||'load'));}
  function cleanKey(value){return ModelAPI.cleanKey(value);}
  const prefs=()=>Store.settings();
  function applyAppearance(){
    const p=prefs(),systemDark=window.matchMedia('(prefers-color-scheme:dark)').matches;
    const dark=(p.appearance||'dark')==='system'?systemDark:p.appearance!=='light';
    document.documentElement.dataset.theme=dark?'dark':'light';
    request('appearance',{dark}).catch(()=>{});
    const native=Number(window.__iosTextScale)||1,manual=Number(p.textScale)||1;
    document.documentElement.style.setProperty('--text-scale',String(Math.max(.9,Math.min(1.8,native*manual))));
  }
  function refreshSettings(){
    const p=profile();
    $('set-base').value=prefs().base||'https://open.bigmodel.cn/api/paas/v4';
    $('set-key').value=prefs().key||'';
    $('set-model').value=prefs().model||'glm-4.6v-flash';
    $('set-minimax').value=prefs().minimaxKey||'';
    $('set-voice-region').value=prefs().minimaxRegion||'cn';
    $('set-voice').checked=prefs().voiceEnabled===true;
    if($('btn-proactive')){$('btn-proactive').textContent='主动消息：'+(prefs().proactive===false?'关':'开');$('btn-proactive').setAttribute('aria-pressed',String(prefs().proactive!==false));}
    for(const id of ['load','zuo','lin'])$('profile-name-'+id).value=Store.profile().names?.[id]||'';
    $('profile-birthday').value=p.birthday||'';
    for(const key of ['proactiveCalls','sleepReminder','jealousy','spriteFull','background'])$('profile-'+key).checked=key==='proactiveCalls'||key==='sleepReminder'?p[key]!==false:!!p[key];
    for(const [key]of favorites)$('profile-favorite-'+key).value=p.loadFavorites?.[key]||'';
    if($('ui-home-videos'))$('ui-home-videos').checked=prefs().homeVideos!==false;
    if($('home-video-setting-status'))$('home-video-setting-status').textContent=window.HomeCardVideos?.snapshot().error||'';
    $('ui-appearance').value=prefs().appearance||'dark';$('ui-text-size').value=String(prefs().textScale||1);
    $('profile-avatar-preview').src=p.avatar||'icons/icon-192.png';
    for(const cid of Object.keys(voices))$('profile-avatar-'+cid+'-preview').src=p.charAvatars?.[cid]||'Companion/sprites/'+cid+'_normal.webp';
    $('voice-status').textContent='';$('settings-save-status').textContent='';
    if($('ios-voice-mode'))$('ios-voice-mode').value=storyMode();
    if(typeof renderBgm==='function')renderBgm();
    if(typeof renderV23Home==='function'&&$('v23-sprite'))renderV23Home();
  }
  function savePreferences(){
    const names={...Store.profile().names};for(const id of ['load','zuo','lin'])names[id]=$('profile-name-'+id).value.trim()||names[id]||'你';
    const birthday=$('profile-birthday').value.trim();
    if(birthday&&!/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(birthday))throw new Error('生日请填写为 MM-DD，例如 03-15');
    if(birthday){const [m,d]=birthday.split('-').map(Number);if(new Date(2000,m-1,d).getMonth()!==m-1)throw new Error('生日日期不存在，请检查月份和日期');}
    const cp={...profile(),name:names.load,birthday,loadFavorites:Object.fromEntries(favorites.map(([k])=>[k,$('profile-favorite-'+k).value.trim()]))};
    for(const key of ['proactiveCalls','sleepReminder','jealousy','spriteFull','background'])cp[key]=$('profile-'+key).checked;
    cp.lockEnabled=false;cp.lockApps=[];cp.proactive=prefs().proactive!==false;
    Store.saveSettings({base:$('set-base').value.trim(),key:cleanKey($('set-key').value),model:$('set-model').value.trim(),minimaxKey:cleanKey($('set-minimax').value),minimaxRegion:$('set-voice-region').value,voiceEnabled:$('set-voice').checked,profile:{...Store.profile(),names},companionProfile:cp});
    if(window.PLAYER)PLAYER.names=names;for(const id of Object.keys(names))if(window.CHARACTERS?.[id])CHARACTERS[id].callUser=names[id];
    $('set-key').value=prefs().key;$('set-minimax').value=prefs().minimaxKey;save();
    $('settings-save-status').textContent='已保存，聊天和剧情共用这些设置。';return true;
  }
  function buildSettings(){
    const modelField=$('set-model'),models=document.createElement('div');
    models.innerHTML='<button type="button" class="btn" id="fetch-models">获取可用模型</button><label>选择接口返回的模型<select id="available-models" disabled><option value="">先获取模型列表，或继续手动填写</option></select></label><p id="models-status" class="status" role="status" aria-live="polite"></p>';
    modelField.closest('label').after(models);
    const status=$('models-status'),select=$('available-models'),button=$('fetch-models');let revision=0;
    for(const id of ['set-base','set-key'])$(id).addEventListener('input',()=>{revision++;select.replaceChildren(new Option('接口或 Key 已改变，请重新获取',''));select.disabled=true;status.textContent='';});
    button.onclick=async()=>{
      const current=++revision;button.disabled=true;status.textContent='正在获取该接口允许使用的模型…';
      try{const result=await ModelAPI.discover($('set-base').value,$('set-key').value);if(current!==revision)return;
        select.replaceChildren(new Option('请选择模型，不会覆盖当前模型',''),...result.ids.map(id=>new Option(id,id)));select.disabled=false;
        if(result.ids.includes(modelField.value.trim()))select.value=modelField.value.trim();
        status.textContent='已读取 '+result.ids.length+' 个模型。选择后应用；也可以手动填写。';
      }catch(error){if(current===revision)status.textContent=error.message;}finally{button.disabled=false;}
    };
    select.onchange=()=>{if(!select.value)return;modelField.value=select.value;Store.saveSettings({model:select.value});save();status.textContent='已选择：'+select.value;};
    $('btn-test').addEventListener('click',event=>{try{Store.saveSettings({base:$('set-base').value.trim(),key:cleanKey($('set-key').value),model:modelField.value.trim()});}catch(error){event.stopImmediatePropagation();status.textContent=error.message;}},true);
    const body=$('unified-settings-body'),personal=document.createElement('section');personal.className='group';personal.id='personal-settings';
    const storage=document.createElement('section');storage.className='group';storage.id='local-save-settings';storage.innerHTML='<h3>本机存档</h3><p class="hint">聊天和记忆保存在手机内，不会因模型上下文限制自动删除旧记录。原生存档保留校验与恢复副本，仍需足够的手机可用空间。</p><p id="local-save-status" role="status" aria-live="polite"></p><div class="row"><button type="button" class="btn" id="retry-local-save">立即保存</button><button type="button" class="btn" id="export-local-save">导出存档备份</button></div><p class="hint">备份包含聊天、记忆及模型设置，请保存到自己的文件中。</p>';body.prepend(storage);
    const storageStatus=$('local-save-status');
    function refreshSaveStatus(){const state=window.EmptyBoxPersistence?.snapshot();storageStatus.textContent=state?.error?'尚未保存：'+state.error:state?.pending?'正在保存到本机…':state?.native?'存档位置：本机应用文件 · 已启用恢复副本':'存档位置：网页本地存储';}
    $('retry-local-save').onclick=async()=>{try{Store.flush();await window.EmptyBoxPersistence?.whenSaved();refreshSaveStatus();}catch(error){storageStatus.textContent='保存未完成：'+error.message;}};
    $('export-local-save').onclick=async()=>{const b=$('export-local-save');b.disabled=true;try{Store.flush();await window.EmptyBoxPersistence?.whenSaved();const result=await request('state.export');storageStatus.textContent=result?.shared?'已通过系统分享面板导出存档':'已取消导出，存档未修改';}catch(error){storageStatus.textContent='导出未完成：'+error.message;}finally{b.disabled=false;}};refreshSaveStatus();
    personal.innerHTML='<h3>个人资料与称呼</h3><p class="hint">一份资料用于聊天、群聊和陪伴，原聊天与记忆保留。</p>'+['load','zuo','lin'].map((id,i)=>'<label>'+['Load','左见','林创'][i]+' 对你的称呼<input id="profile-name-'+id+'" maxlength="40" autocomplete="nickname"></label>').join('')+'<label>生日（可选）<input id="profile-birthday" placeholder="MM-DD" maxlength="5" inputmode="numeric"></label><div class="avatar-editor"><img id="profile-avatar-preview" alt="我的头像"><label class="btn">选择头像<input id="profile-avatar" type="file" accept="image/*" hidden></label><button class="btn ghost" id="profile-remove-avatar">移除头像</button></div><details open><summary>角色头像与 Load 的喜好</summary>'+Object.keys(voices).map((cid,i)=>'<div class="avatar-editor"><img id="profile-avatar-'+cid+'-preview" alt="'+['Load','左见','林创'][i]+'头像"><label class="btn">更换'+['Load','左见','林创'][i]+'头像<input id="profile-avatar-'+cid+'" type="file" accept="image/*" hidden></label><button class="btn ghost" data-remove-avatar="'+cid+'">移除</button></div>').join('')+favorites.map(([key,label])=>'<label>'+label+'<input id="profile-favorite-'+key+'" maxlength="80"></label>').join('')+'</details>';
    body.insertBefore(personal,body.firstChild);
    const behavior=document.createElement('section');behavior.className='group';behavior.id='behavior-settings';
    behavior.innerHTML='<h3>聊天与陪伴</h3>'+[['proactiveCalls','角色主动来电'],['sleepReminder','23 点后睡眠提醒'],['jealousy','Load 吃醋互动'],['spriteFull','聊天立绘全屏'],['background','后台消息（由 iOS 调度）']].map(([key,label])=>'<label class="toggle-row"><span>'+label+'</span><input id="profile-'+key+'" type="checkbox"></label>').join('')+'<p class="hint">后台唤醒由 iOS 决定，不保证固定间隔。</p>';
    body.insertBefore(behavior,$('voice-settings-group').nextSibling);
    const appearance=document.createElement('section');appearance.className='group';appearance.innerHTML='<h3>显示与阅读</h3><label>外观<select id="ui-appearance"><option value="dark">深色 · 原版氛围</option><option value="light">浅色</option><option value="system">跟随系统</option></select></label><label>文字大小<select id="ui-text-size"><option value="1">标准</option><option value="1.15">较大</option><option value="1.3">更大</option></select></label><p class="hint">同时跟随 iPhone 的文字大小设置，长内容可以滚动查看。</p>';
    body.insertBefore(appearance,behavior.nextSibling);
    const homeVideo=document.createElement('div');homeVideo.innerHTML='<label class="toggle-row"><span>首页人物视频</span><input id="ui-home-videos" type="checkbox" aria-describedby="home-video-setting-hint"></label><p class="hint" id="home-video-setting-hint">v2.3 沉浸首页以立绘为主，卡片视频不自动播放；此开关保留原偏好，关闭后清除卡片视频素材。</p><p class="hint" id="home-video-setting-status" role="status" aria-live="polite"></p>';
    appearance.append(homeVideo);
    $('ui-home-videos').checked=prefs().homeVideos!==false;
    const videoStatus=()=>{const snapshot=window.HomeCardVideos?.snapshot();$('home-video-setting-status').textContent=snapshot?.error||'';};
    $('ui-home-videos').onchange=()=>{Store.saveSettings({homeVideos:$('ui-home-videos').checked});save();document.dispatchEvent(new Event('home-video-setting'));videoStatus();};
    document.addEventListener('home-video-state',videoStatus);

    $('ui-appearance').onchange=()=>{Store.saveSettings({appearance:$('ui-appearance').value});applyAppearance();save();};
    $('ui-text-size').onchange=()=>{Store.saveSettings({textScale:Number($('ui-text-size').value)});applyAppearance();save();};
    const foot=document.createElement('div');foot.className='settings-save';foot.innerHTML='<p id="settings-save-status" role="status" aria-live="polite"></p><button class="btn primary" id="save-unified-settings">保存设置</button>';
    body.append(foot);$('save-unified-settings').onclick=()=>{try{savePreferences();}catch(e){$('settings-save-status').textContent=e.message;}};
    for(const cid of ['self',...Object.keys(voices)]){
      const input=$('profile-avatar'+(cid==='self'?'':'-'+cid));input.onchange=async()=>{try{if(!input.files?.[0])return;const url=await compressImage(input.files[0]);const cp={...profile()};if(cid==='self')cp.avatar=url;else cp.charAvatars={...cp.charAvatars,[cid]:url};Store.saveSettings({companionProfile:cp});save();$('profile-avatar'+(cid==='self'?'':'-'+cid)+'-preview').src=url;}catch(e){IOSBridge.toast(e.message);}finally{input.value='';}};
    }
    $('profile-remove-avatar').onclick=()=>{Store.saveSettings({companionProfile:{...profile(),avatar:''}});save();$('profile-avatar-preview').src='icons/icon-192.png';};
    personal.querySelectorAll('[data-remove-avatar]').forEach(button=>button.onclick=()=>{const cid=button.dataset.removeAvatar;Store.saveSettings({companionProfile:{...profile(),charAvatars:{...profile().charAvatars,[cid]:''}}});save();$('profile-avatar-'+cid+'-preview').src='Companion/sprites/'+cid+'_normal.webp';});
    const bg=document.createElement('div');bg.className='row';bg.innerHTML='<label class="btn">更换聊天背景<input id="unified-chat-bg" type="file" accept="image/*" hidden></label><button class="btn ghost" id="unified-clear-bg">恢复默认聊天背景</button>';behavior.append(bg);
    $('unified-chat-bg').onchange=async e=>{try{if(!e.target.files?.[0])return;const url=await compressImage(e.target.files[0]);Store.saveSettings({companionProfile:{...profile(),chatBg:url}});save();IOSBridge.toast('聊天背景已保存');}catch(error){IOSBridge.toast(error.message);}finally{e.target.value='';}};
    $('unified-clear-bg').onclick=()=>{Store.saveSettings({companionProfile:{...profile(),chatBg:''}});save();IOSBridge.toast('已恢复默认聊天背景');};
    $('btn-stop-voice').onclick=()=>{stopSpeech();$('voice-status').textContent='已停止';};
    const system=document.createElement('label');system.innerHTML='剧情与日程配音<select id="ios-voice-mode"><option value="japanese">日语角色配音（共用上方配置）</option><option value="off">关闭剧情配音</option><option value="system">系统中文朗读</option><option value="deepseek">旧服务商 TTS（未验证）</option></select>';
    $('voice-settings-group').append(system);$('ios-voice-mode').value=storyMode();$('ios-voice-mode').onchange=()=>{const mode=$('ios-voice-mode').value;Store.saveSettings({storyVoiceMode:mode,voiceMode:['system','deepseek'].includes(mode)?mode:'off'});save();stopSpeech();request('stop').catch(()=>{});};
    const storyHint=document.createElement('p');storyHint.className='hint';storyHint.textContent='剧情与日程中的角色台词显示完成后播放，点击快进也会触发；使用同一模型翻译和 MiniMax Key。日语模式需开启上方“启用日语配音”。';system.after(storyHint);
    // Hidden usage controls describe a platform gap, not a usable permission request.
    const usage=$('btn-perm-usage')?.closest('.mem-item');if(usage){usage.classList.add('platform-note');$('btn-perm-usage').disabled=true;$('btn-perm-usage').textContent='iOS 暂不支持';}
    for(const b of document.querySelectorAll('button.icon-btn'))if(!b.hasAttribute('aria-label'))b.setAttribute('aria-label',b.title||b.textContent.trim()||'操作');
    refreshSettings();
  }
  function compressImage(file){return new Promise((resolve,reject)=>{if(file.size>20_000_000){reject(new Error('图片超过20MB，请选择较小的图片'));return;}const reader=new FileReader();reader.onerror=()=>reject(new Error('图片读取失败，请重新选择'));reader.onload=()=>{const img=new Image();img.onerror=()=>reject(new Error('不是可读取的图片'));img.onload=()=>{const canvas=document.createElement('canvas'),scale=Math.min(1,400/Math.max(img.width,img.height));canvas.width=Math.max(1,Math.round(img.width*scale));canvas.height=Math.max(1,Math.round(img.height*scale));canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL('image/jpeg',.85));};img.src=reader.result;};reader.readAsDataURL(file);});}
  async function testVoice(){
    const token=++lastTest,b=$('btn-test-voice');b.disabled=true;
    try{savePreferences();const result=await request('minimax.tts',{key:cleanKey($('set-minimax').value),region:$('set-voice-region').value,text:'来てくれたんだ。ずっと待っていた。',voice:voices[$('set-voice-character').value],model:'speech-02-hd',speed:.95});
      if(token!==lastTest)return;await request('voice.play',{data:result.data});
    }finally{b.disabled=false;}
  }
  function stopSpeech(){generation++;lastTest++;storyPipeline.stop();request('voice.stop').catch(()=>{});}
  function storyMode(){return prefs().storyVoiceMode||(prefs().voiceEnabled?'japanese':prefs().voiceMode||'off');}
  async function playStoryLine(line){
    if(!line?.text?.trim())return;
    const mode=storyMode();if(mode==='off')return;
    if(mode==='japanese'){
      if(!prefs().voiceEnabled)return;
      if(!cleanKey(prefs().minimaxKey))throw new Error('剧情日语配音需要在设置填写 MiniMax Key');
      return speak(line.cid,line.text,line.prepared);
    }
    const character=window.CHARACTERS?.[line.cid];if(character)Voice.speak(character,line.text);
  }
  const speechServices={
    translate:async (text,options={})=>{
      const p=prefs();if(!p.key)throw new Error('日文翻译需要模型 Key，请到设置填写');
      const raw=await NativeHttp.post(ModelAPI.url(p.base),JSON.stringify({'Content-Type':'application/json',Authorization:'Bearer '+cleanKey(p.key)}),JSON.stringify({model:p.model,messages:[{role:'system',content:'将台词翻译为自然日语，只输出译文，不解释。'},{role:'user',content:text}],temperature:.3,max_tokens:600}),options);
      const json=JSON.parse(raw);if(json.error)throw new Error('日文翻译失败，请检查模型接口设置');
      const translated=json.choices?.[0]?.message?.content?.trim();if(!translated)throw new Error('翻译没有返回内容，请重试');return translated;
    },
    synthesize:(cid,text,options={})=>{
      const p=prefs(),id=characterIDs[cid]||cid;
      if(!Object.prototype.hasOwnProperty.call(voices,id))throw new Error('配音角色映射无效');
      const cp=p.companionProfile||{},voice=options.perCharacter?(cp.voices?.[id]||voices[id]):voices[id];
      return request('minimax.tts',{key:cleanKey(p.minimaxKey),region:p.minimaxRegion||'cn',text,voice,model:'speech-02-hd',speed:options.perCharacter?(id==='zj'?.88:id==='lc'?.90:.95):.95,...(options.scope?{scope:options.scope}:{})});
    }
  };
  const storyPipeline=SpeechPipeline.create({...speechServices,play:audio=>request('voice.play',{data:audio.data}),limit:24});
  function prepareStoryLine(line){
    const p=prefs();if(!line?.text?.trim()||storyMode()!=='japanese'||!p.voiceEnabled||!cleanKey(p.minimaxKey))return null;
    return storyPipeline.prepare(line.cid,[line.text],JSON.stringify([p.base,p.model,p.key,p.minimaxKey,p.minimaxRegion]));
  }
  async function speak(cid,text,prepared=null){
    if(!prefs().voiceEnabled||!cleanKey(prefs().minimaxKey))return;
    const run=++generation,job=prepared||prepareStoryLine({cid,text});
    if(job&&run===generation)await job.play();
  }

  window.UnifiedUI={speechServices,openRoute,openChat,refreshSettings,savePreferences,testVoice,speak,stopSpeech,storyMode,playStoryLine,prepareStoryLine,applyAppearance,compressImage};
  $('activity-grid').addEventListener('click',e=>{const b=e.target.closest('[data-route]');if(b)openRoute(b.dataset.route);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopSpeech();});
  window.matchMedia('(prefers-color-scheme:dark)').addEventListener('change',applyAppearance);
  window.__iosAppearance=snapshot=>{window.__iosTextScale=snapshot.textScale||1;applyAppearance();};
  
  /* ---- v2.3 immersive home, feature drawer and shared BGM panel ---- */
  const V23_CHARS=[
    {daily:'load',id:'load',name:'Load',line:'……你终于来了。我一直在。'},
    {daily:'zuo',id:'zj',name:'左见',line:'哟，你来了。别装没看见我。'},
    {daily:'lin',id:'lc',name:'林创',line:'……你来了。画还没收起来。'}];
  const BGM_TRACKS=[["01_infer","推理"],["02_question","疑问"],["03_romantic","浪漫"],["04_schoolday","校园日常"],["05_sad","悲伤"],["06_warm","温暖"],["07_elf","妖精"],["08_loadsad","Load 的悲伤"],["09_fantasy","幻想"],["10_club","Club"],["11_beautiful","Beautiful"],["12_bjy06","背景乐 06"],["13_daily","日常"],["14_emptybox","空盒子"],["15_forever","永远"],["16_handsome","Handsome"],["17_islove","是爱"],["18_kb","KB"],["19_lclove","林创的爱"],["20_lclove1","林创的爱 2"],["21_load","Load"],["22_memory","记忆"],["23_nogood","不安"],["24_nogood1","不安 2"],["25_sj","SJ"],["26_theend","终幕"],["27_uneasy","不安 3"],["28_zjlove","左见的爱"],["29_zjm","左见 M"],["30_zjm2","左见 M2"]];
  let v23Char='load',bgmPlaying=false;
  const v23Icon=path=>'<svg class="v23-icon" viewBox="0 0 24 24" aria-hidden="true">'+path+'</svg>';
  const V23_ICONS={
    chat:'<path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/>',
    group:'<circle cx="8" cy="9" r="3"/><circle cx="16.5" cy="9" r="3"/><path d="M3.5 19c.8-2.6 2.5-4 4.5-4s3.7 1.4 4.5 4M13 15.4c2.4-.9 5.6.5 6.7 3.6"/>',
    shura:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z"/>',
    date:'<path d="M12 20s-7-4.6-9.3-9C1.2 7.9 3.2 4.5 6.6 4.5c2 0 3.9 1.1 5.4 3 1.5-1.9 3.4-3 5.4-3 3.4 0 5.4 3.4 3.9 6.5C19 15.4 12 20 12 20z"/>',
    listen:'<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="7" rx="2"/><rect x="17" y="14" width="4" height="7" rx="2"/>',
    call:'<path d="M5 4h4l1.5 4.5L8 10a12 12 0 0 0 6 6l1.5-2.5L20 15v4a2 2 0 0 1-2.2 2A17 17 0 0 1 3 6.2 2 2 0 0 1 5 4z"/>',
    memory:'<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/>',
    look:'<path d="M8 4L3 8l3 3 2-1v10h8V10l2 1 3-3-5-4a4 4 0 0 1-8 0z"/>',
    voice:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    sleep:'<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
    sticker:'<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/>',
    persona:'<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.4 3.8-5 7-5s5.8 1.6 7 5"/>',
    settings:'<path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="17" r="2.2"/>',
    music:'<path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>',
    play:'<path d="M8 5v14l11-7z"/>',pause:'<path d="M8 5v14M16 5v14"/>'};
  function v23Current(){return V23_CHARS.find(c=>c.id===v23Char)||V23_CHARS[0];}
  function v23Greeting(){
    const name=Store.profile().names?.[v23Current().daily]||profile().name||'';
    const h=new Date().getHours();
    const when=h<5?'夜深了':h<11?'早上好':h<14?'中午好':h<18?'下午好':h<23?'晚上好':'夜深了';
    return when+(name?'，'+name:'')+'。今天想见谁？';
  }
  function renderV23Home(){
    const home=$('screen-home');if(!home||!$('v23-sprite'))return;
    const c=v23Current();home.dataset.v23Char=c.id;
    const sprite=$('v23-sprite'),src='assets/chars/'+({load:'load_home1',zj:'zuo_home',lc:'lin_home'}[c.id])+'/neutral.webp';
    if(sprite.getAttribute('src')!==src){sprite.src=src;sprite.classList.remove('v23-swap');void sprite.offsetWidth;sprite.classList.add('v23-swap');}
    sprite.alt=''; // decorative home stage (aria-hidden); a named alt duplicates the scene/chat sprite labels
    $('v23-name').textContent=c.name;$('v23-line').textContent=c.line;const mt=$('v23-meta-text');if(mt)mt.textContent='只属于你的 '+c.name;const wm=$('v23-watermark');if(wm)wm.textContent=c.name.toUpperCase();
    $('v23-greeting').textContent=v23Greeting();
    const who=$('v23-drawer-who');if(who)who.textContent=c.name;
    const wrap=$('v23-avatars');wrap.replaceChildren();
    for(const item of V23_CHARS){
      const b=document.createElement('button');b.type='button';b.className='v23-avatar v23-press';
      b.setAttribute('aria-label','切换到'+item.name);b.setAttribute('aria-pressed',String(item.id===v23Char));
      const img=document.createElement('img');img.alt='';img.loading='lazy';img.decoding='async';
      img.src=profile().charAvatars?.[item.id]||'Companion/sprites/'+item.id+'_normal.webp';
      img.onerror=()=>{img.onerror=null;img.src='Companion/full/'+item.id+'_normal.webp';};
      b.appendChild(img);const lab=document.createElement('span');lab.className='v23-avatar-name';lab.textContent=item.name;b.appendChild(lab);b.onclick=()=>{v23Char=item.id;renderV23Home();};
      wrap.appendChild(b);
    }
    renderBgm();
  }
  // Generation counters cancel stale close timers/rAFs when a panel is
  // reopened within the 380ms close window; otherwise the old timer can set
  // hidden=true after reopening, leaving an open-but-invisible drawer.
  let drawerGen=0,bgmGen=0,drawerHideTimer=null,bgmHideTimer=null;
  function openDrawer(open){
    const drawer=$('v23-drawer'),scrim=$('v23-scrim');if(!drawer)return;
    const gen=++drawerGen;clearTimeout(drawerHideTimer);
    if(open){drawer.hidden=false;requestAnimationFrame(()=>{if(gen!==drawerGen)return;drawer.hidden=false;drawer.classList.add('open');scrim.classList.add('open');});}
    else{drawer.classList.remove('open');scrim.classList.remove('open');drawerHideTimer=setTimeout(()=>{if(gen===drawerGen&&!drawer.classList.contains('open'))drawer.hidden=true;},380);}
  }
  function openBgm(open){
    const panel=$('v23-bgm-panel'),scrim=$('v23-scrim');if(!panel)return;
    const gen=++bgmGen;clearTimeout(bgmHideTimer);
    if(open){renderBgm();panel.hidden=false;requestAnimationFrame(()=>{if(gen!==bgmGen)return;panel.hidden=false;panel.classList.add('open');scrim.classList.add('open');});}
    else{panel.classList.remove('open');if(!$('v23-drawer')?.classList.contains('open'))scrim.classList.remove('open');
      bgmHideTimer=setTimeout(()=>{if(gen===bgmGen&&!panel.classList.contains('open'))panel.hidden=true;},380);}
  }
  function bgmProfile(){return profile();}
  function saveBgm(patch){Store.saveSettings({companionProfile:{...profile(),...patch}});save();}
  function renderBgm(){
    const p=bgmProfile(),track=BGM_TRACKS.find(t=>t[0]===p.bgm);
    const label=track?(bgmPlaying?'正在播放：':'已暂停：')+track[1]:'未选择';
    if($('v23-bgm-title'))$('v23-bgm-title').textContent=track?track[1]:'背景音乐';
    if($('v23-bgm-state'))$('v23-bgm-state').textContent=track?(bgmPlaying?'正在播放':'已暂停')+' · 点开选曲':'未选择 · 点开选曲';
    $('v23-bgm-quick')?.classList.toggle('playing',!!track&&bgmPlaying);
    if($('v23-bgm-now'))$('v23-bgm-now').textContent=label;
    if($('bgm-settings-now'))$('bgm-settings-now').textContent=label+' · 首页、私聊与设置共用同一选择';
    if($('v23-bgm-volume'))$('v23-bgm-volume').value=String(p.bgmVolume??0.35);
    if($('v23-bgm-toggle'))$('v23-bgm-toggle').innerHTML=v23Icon(bgmPlaying?V23_ICONS.pause:V23_ICONS.play);
    const list=$('v23-bgm-list');if(!list)return;list.replaceChildren();
    for(const [id,name] of BGM_TRACKS){
      const b=document.createElement('button');b.type='button';
      b.className='v23-bgm-item v23-press'+(p.bgm===id?' active':'');
      b.innerHTML=v23Icon(V23_ICONS.music)+'<strong></strong>';b.querySelector('strong').textContent=name;
      b.setAttribute('aria-pressed',String(p.bgm===id));
      b.onclick=()=>playBgm(id);list.appendChild(b);
    }
  }
  async function playBgm(id){
    const volume=Number(bgmProfile().bgmVolume??0.35);
    saveBgm({bgm:id});
    try{await request('bgm.play',{file:id+'.mp3',volume,loop:true});bgmPlaying=true;}
    catch(e){bgmPlaying=false;IOSBridge.toast(e.message||'背景音乐播放失败');}
    renderBgm();
  }
  async function toggleBgm(){
    const p=bgmProfile();
    if(!p.bgm){await playBgm(BGM_TRACKS[0][0]);return;}
    try{
      if(bgmPlaying){await request('bgm.command',{command:'pause'});bgmPlaying=false;}
      else{await request('bgm.play',{file:p.bgm+'.mp3',volume:Number(p.bgmVolume??0.35),loop:true});bgmPlaying=true;}
    }catch(e){IOSBridge.toast(e.message||'背景音乐播放失败');}
    renderBgm();
  }
  function buildV23(){
    if(!$('v23-grid'))return;
    const actions=[
      ['chat','私聊',()=>openRoute('chat-'+v23Char)],
      ['group','群聊',()=>openRoute('group')],
      ['shura','修罗场',()=>document.getElementById('three-person-portrait-entry')?.click()],
      ['date','约会',()=>openRoute('date-'+v23Char)],
      ['listen','听歌',()=>openRoute('listen')],
      ['call','电话',()=>openRoute('call-'+v23Char)],
      ['memory','记忆',()=>openRoute('memory-'+v23Char)],
      ['look','换装',()=>openRoute('look-'+v23Char)],
      ['voice','倾听',()=>openRoute('voice-'+v23Char)],
      ['sleep','睡眠',()=>openRoute('sleep')],
      ['sticker','表情包',()=>openRoute('sticker-'+v23Char)],
      ['persona','人设广场',()=>window.PersonaSquare?.open()],
      ['settings','设置',()=>$('btn-settings')?.click()]];
    const grid=$('v23-grid');
    for(const [icon,label,run] of actions){
      const b=document.createElement('button');b.type='button';b.className='v23-press';b.dataset.route=icon;
      b.innerHTML='<span class="v23-tile">'+v23Icon(V23_ICONS[icon])+'</span><span></span>';
      b.lastChild.textContent=label;
      b.onclick=()=>{openDrawer(false);run();};grid.appendChild(b);
    }
    $('v23-chat').onclick=()=>openRoute('chat-'+v23Char);
    $('v23-call').onclick=()=>openRoute('call-'+v23Char);
    $('v23-date').onclick=()=>openRoute('date-'+v23Char);
    $('v23-shura').onclick=()=>document.getElementById('three-person-portrait-entry')?.click();
    document.querySelectorAll('[data-v23-route]').forEach(b=>b.onclick=()=>openRoute(b.dataset.v23Route));
    $('v23-story').onclick=()=>{const c=v23Current();
      document.querySelector('#cards .character-pair:nth-child('+(V23_CHARS.indexOf(c)+1)+') .story-entry')?.click();};
    const goSettings=()=>$('btn-settings')?.click();
    $('v23-home-settings').onclick=goSettings;$('v23-dock-settings').onclick=goSettings;
    $('v23-dock-home').onclick=()=>{openDrawer(false);openBgm(false);window.scrollTo(0,0);};
    $('v23-dock-all').onclick=()=>openDrawer(true);
    $('v23-scrim').onclick=()=>{openDrawer(false);openBgm(false);};
    $('v23-bgm-quick').onclick=()=>openBgm(true);
    $('v23-bgm-close').onclick=()=>openBgm(false);
    $('v23-bgm-toggle').onclick=toggleBgm;
    $('v23-bgm-clear').onclick=async()=>{saveBgm({bgm:''});bgmPlaying=false;
      try{await request('bgm.command',{command:'pause'});}catch(e){}renderBgm();};
    $('v23-bgm-volume').addEventListener('input',e=>{
      const volume=Math.max(0,Math.min(1,Number(e.target.value)||0));saveBgm({bgmVolume:volume});
      request('bgm.command',{command:'volume',volume}).catch(()=>{});});
    const openSettingsBgm=()=>openBgm(true);
    if($('btn-bgm-open'))$('btn-bgm-open').onclick=openSettingsBgm;
    if($('btn-perm-mic'))$('btn-perm-mic').onclick=async()=>{
      const st=$('perm-mic-status');
      try{await request('record.start');await request('record.cancel');if(st)st.textContent='麦克风可用';}
      catch(e){if(st)st.textContent=e.message||'麦克风不可用，请在系统设置中允许';}};
    if($('btn-perm-photo'))$('btn-perm-photo').onclick=()=>{
      const st=$('btn-perm-photo');st.textContent='已说明';
      IOSBridge.toast('发图片、换头像时系统会弹出照片选择器，无需预先授权');};
    request('notifications.status').then(allowed=>{
      const st=$('perm-notif-status');if(st)st.textContent=allowed?'通知已开启':'通知未开启，主动消息与来电提醒可能收不到';
      const b=$('btn-perm-notif');if(b&&allowed){b.textContent='已开启';b.disabled=true;}
    }).catch(()=>{});
    let touchX=null,touchY=null;
    const home=$('screen-home');
    home.addEventListener('touchstart',e=>{touchX=e.touches[0].clientX;touchY=e.touches[0].clientY;},{passive:true});
    home.addEventListener('touchend',e=>{
      if(touchX==null)return;const dx=e.changedTouches[0].clientX-touchX,dy=e.changedTouches[0].clientY-touchY;
      touchX=touchY=null;
      if(Math.abs(dx)>56&&Math.abs(dx)>Math.abs(dy)*1.4){
        const i=V23_CHARS.findIndex(c=>c.id===v23Char);
        v23Char=V23_CHARS[(i+(dx<0?1:V23_CHARS.length-1))%V23_CHARS.length].id;renderV23Home();
      }else if(dy<-72&&Math.abs(dy)>Math.abs(dx)*1.4&&!$('v23-drawer').classList.contains('open'))openDrawer(true);
    },{passive:true});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'){openDrawer(false);openBgm(false);}});
    new MutationObserver(()=>{if(home.classList.contains('active'))renderV23Home();})
      .observe(home,{attributes:true,attributeFilter:['class']});
    window.HomeCardVideos?.setCovered(true);
    renderV23Home();
  }


  /* build35: settings 36px colored icon rows (preview #page-settings) */
  function decorateSettings(){
    const ICONS=[
      [/人设|称呼|名字|头像|资料/,'#7b5cff,#a04dff','<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.4 3.8-5 7-5s5.8 1.6 7 5"/>'],
      [/生日/,'#e5484d,#ff7a59','<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>'],
      [/喜好|喜欢|书|食物|水果|动物|运动|天气|无聊|愿望/,'#f59e0b,#ff8a3d','<path d="M12 20s-7-4.6-9.3-9C1.2 7.9 3.2 4.5 6.6 4.5c2 0 3.9 1.1 5.4 3 1.5-1.9 3.4-3 5.4-3 3.4 0 5.4 3.4 3.9 6.5C19 15.4 12 20 12 20z"/>'],
      [/Key|接口|模型|连接/,'#2f6fd0,#22b8a8','<circle cx="8" cy="15" r="4.5"/><path d="M11.5 11.5 20 3M16 7l3 3"/>'],
      [/配音|语音|试听|区域/,'#ff5c8a,#c86bff','<path d="M4 10v4h3l5 4V6l-5 4H4z"/><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/>'],
      [/主动|通知|消息|电话|睡觉|吃醋/,'#22c55e,#2ee6a8','<path d="M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>'],
      [/记忆/,'#8b6cff,#38b6d8','<path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z"/>'],
      [/CG|图鉴|图片|背景/,'#38b6d8,#7b5cff','<rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M3 17l5-4 4 3 3-2 6 4"/>'],
      [/音乐|选曲/,'#ff5a4e,#ff8a3d','<path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>'],
      [/权限|麦克风|照片|时长/,'#64748b,#94a3b8','<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/>'],
      [/外观|文字|显示|阅读/,'#a04dff,#ff5c8a','<circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M5 5l1.8 1.8M17.2 17.2 19 19M19 5l-1.8 1.8M6.8 17.2 5 19"/>'],
      [/存档|数据|清空|重置|诊断|备份/,'#e5484d,#7b5cff','<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'],
      [/关于/,'#7b5cff,#38b6d8','<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>']];
    const pick=t=>ICONS.find(([re])=>re.test(t))||ICONS[0];
    document.querySelectorAll('#unified-settings-body .group').forEach(g=>{
      const h=g.querySelector(':scope>h3');
      if(h&&!h.querySelector('.v23-set-ic')){
        const[,grad,path]=pick(h.textContent);
        const ic=document.createElement('span');ic.className='v23-set-ic';
        ic.style.background='linear-gradient(135deg,'+grad+')';
        ic.innerHTML='<svg class="v23-icon" viewBox="0 0 24 24" aria-hidden="true">'+path+'</svg>';
        h.prepend(ic);
      }
      g.querySelectorAll(':scope>label, :scope>details>label').forEach(l=>{
        if(l.querySelector('.v23-set-row'))return;
        const text=[...l.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent.trim()).join('')||l.textContent.trim().slice(0,24);
        if(!text)return;
        const[,grad,path]=pick(text);
        const row=document.createElement('span');row.className='v23-set-row';
        row.innerHTML='<span class="v23-set-ic" style="background:linear-gradient(135deg,'+grad+')"><svg class="v23-icon" viewBox="0 0 24 24" aria-hidden="true">'+path+'</svg></span><span class="v23-set-copy"><strong></strong></span>';
        row.querySelector('strong').textContent=text;
        [...l.childNodes].filter(n=>n.nodeType===3).forEach(n=>n.remove());
        l.prepend(row);l.classList.add('v23-set-label');
      });
    });
  }
  buildSettings();applyAppearance();buildV23();
  (function(){const body=$('unified-settings-body');if(!body||$('persona-settings-entry'))return;
    const g=document.createElement('section');g.className='group';g.id='persona-settings-entry';
    g.innerHTML='<h3>角色人设</h3><button type="button" class="v23-persona-row" id="btn-persona-settings"><span class="v23-set-ic" style="background:linear-gradient(135deg,#ff5c8a,#a04dff)"><svg class="v23-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg></span><span class="v23-set-copy"><strong>打开人设广场</strong><small>已自定义人设 · 点开进广场 / 编辑人设</small></span><span class="v23-set-val">›</span></button>';
    body.prepend(g);
    g.querySelector('#btn-persona-settings').onclick=()=>window.PersonaSquare?.open();
  })();
  decorateSettings();
})();
