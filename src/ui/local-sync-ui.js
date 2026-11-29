function mihrabConfirm(message, options = {}) {
  return new Promise((resolve) => {
    const t = (text) => (window.mihrabLocale?.localize ? window.mihrabLocale.localize(text) : text);
    const dialog = document.createElement('dialog');
    dialog.className = 'mihrab-confirm-dialog';
    dialog.dir = document.documentElement.dir || 'rtl';
    if (options.danger) dialog.dataset.tone = 'danger';

    const head = document.createElement('div');
    head.className = 'mihrab-confirm-head';
    const icon = document.createElement('span');
    icon.className = 'mihrab-confirm-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = options.danger
      ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><path d="M12 9v4m0 4h.01"/></svg>'
      : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/></svg>';
    const title = document.createElement('h3');
    title.className = 'mihrab-confirm-title';
    title.textContent = options.title || t('تأكيد الإجراء');
    head.append(icon, title);

    const body = document.createElement('p');
    body.className = 'mihrab-confirm-body';
    body.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'mihrab-confirm-actions';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-secondary';
    cancelBtn.textContent = options.cancelText || t('إلغاء');
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'btn ' + (options.danger ? 'btn-danger' : 'btn-primary');
    confirmBtn.textContent = options.confirmText || t('تأكيد');
    actions.append(cancelBtn, confirmBtn);

    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (dialog.open) dialog.close();
      dialog.remove();
      resolve(value);
    };
    cancelBtn.addEventListener('click', () => finish(false));
    confirmBtn.addEventListener('click', () => finish(true));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    dialog.addEventListener('click', (e) => { if (e.target === dialog) finish(false); });

    dialog.append(head, body, actions);
    document.body.append(dialog);
    dialog.showModal();
    cancelBtn.focus();
  });
}
window.mihrabConfirm = mihrabConfirm;

function bindLocalSync() {
  const panel=document.getElementById('data-settings-section-panel-sync');
  const message=panel.querySelector('[data-sync-message]');
  const content=panel.querySelector('[data-sync-content]');
  const mobile=Boolean(window.MihrabLocalSync);
  const api=mobile?window.MihrabLocalSync:window.mihrabApi;
  const protocolMessage=()=>window.mihrabLocale.t('sync.protocolMismatch');
  let mismatchShown=false;
  function showProtocolWarning(state){
    const blocked=Boolean(state.protocolMismatch||state.links?.some(peer=>peer.protocolMismatch));
    if(blocked&&!mismatchShown){
      mismatchShown=true;
      showOperationResultModal({
        success:false,
        title:'حصل خطأ',
        summary:protocolMessage(),
      });
    }
    if(!blocked)mismatchShown=false;
  }
  let renderTimer=null;
  let busy=false;
  const devices=document.getElementById('sync-device-dialog');
  const deviceList=devices.querySelector('[data-sync-devices]');
  const deviceStatus=devices.querySelector('[data-sync-device-status]');
  let editDirection;
  let editingDevice=false;
  let stream=null;
  let scanFrame=0;
  let cameraGeneration=0;
  let pairingSelect=null;
  const codePrefix='mihrab1.';
  const isInvite=raw=>{
    try {
      const invite=JSON.parse(raw);
      return invite.version===1 && invite.port===17777 &&
        /^[A-Za-z0-9_-]{43}$/.test(invite.invitation||'') &&
        /^[a-f0-9]{64}$/.test(invite.pin||'');
    } catch { return false; }
  };
  const encodeInvite=raw=>codePrefix+btoa(raw).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const decodeInvite=code=>{
    const value=code.replace(/\s+/g,'');
    if(!/^mihrab1\.[A-Za-z0-9_-]{1,700}$/.test(value))throw Error('رمز الربط النصي غير صالح.');
    try{return atob(value.slice(codePrefix.length).replace(/-/g,'+').replace(/_/g,'/'));}
    catch{throw Error('رمز الربط النصي غير صالح.');}
  };
  function showSelect(label,options){
    if(!pairingSelect){
      pairingSelect=document.createElement('select');
      pairingSelect.id='local-sync-select';
      pairingSelect.className='select-field';
      pairingSelect.setAttribute('aria-label',label);
      content.append(pairingSelect);
      installCustomSelect(pairingSelect);
    }
    const selected=pairingSelect.value;
    pairingSelect.replaceChildren(...options.map(([value,text])=>new Option(text,value)));
    if(options.some(([value])=>value===selected))pairingSelect.value=selected;
    content.append(pairingSelect.closest('.custom-select'));
    customSelects.get(pairingSelect)?.sync();
    return pairingSelect;
  }
  const scanner=mobile?document.getElementById('sync-camera-dialog'):null;
  const camera=scanner?.querySelector('video');
  const cameraStatus=scanner?.querySelector('[data-sync-camera-status]');
  scanner?.addEventListener('close',stopCamera);
  const labels={channels:'القنوات',reminders:'التذكيرات',wird:'الأوراد',settings:'المظهر',location:'الموقع'};
  const directions={'phone-to-desktop':'من الهاتف إلى الحاسوب','desktop-to-phone':'من الحاسوب إلى الهاتف','two-way':'مزامنة تبادلية'};
  function button(label,action,style='btn-secondary'){
    const node=document.createElement('button');
    node.type='button';node.className='btn '+style;node.textContent=label;
    node.onclick=()=>run(action);return node;
  }
  // Clean two-part device card: header (icon, real device name + live pill, direction/status, actions) + hairline synced items strip.
  function deviceCard(name,{online,direction,groups,status,hint,kind,actions}){
    const card=document.createElement('div');card.className='local-sync-device';if(online)card.dataset.online='';
    const head=document.createElement('div');head.className='local-sync-device-head';
    const icon=document.createElement('span');icon.className='local-sync-device-icon';icon.setAttribute('aria-hidden','true');
    icon.innerHTML=kind==='desktop'?'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h18v12H3zM8 20h8M12 16v4"/></svg>':'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg>';
    const info=document.createElement('div');info.className='local-sync-device-info';
    const titleRow=document.createElement('div');titleRow.className='local-sync-device-title-row';
    const title=document.createElement('p');title.className='local-sync-device-name';title.dir='auto';title.textContent=name;
    const statusPill=document.createElement('span');statusPill.className='local-sync-status-pill';
    statusPill.textContent=online?'متصل':'غير متصل';
    titleRow.append(title,statusPill);
    const sub=document.createElement('p');sub.className='local-sync-device-sub';
    sub.textContent=[direction,status].filter(Boolean).join(' · ');
    info.append(titleRow,sub);
    head.append(icon,info);
    if(actions){actions.classList.add('local-sync-device-actions');head.append(actions);}
    card.append(head);
    if(groups?.length){
      const row=document.createElement('div');row.className='local-sync-device-groups';
      const label=document.createElement('span');label.className='local-sync-groups-label';label.textContent='المُزامَن:';
      row.append(label);
      for(const group of groups){
        const c=document.createElement('span');c.className='local-sync-chip';c.textContent=group;row.append(c);
      }
      card.append(row);
    }
    if(hint){const h=document.createElement('p');h.className='local-sync-device-hint';h.textContent=hint;card.append(h);}
    return card;
  }
  function note(text){
    const p=document.createElement('p');p.textContent=text;return p;
  }
  async function run(action){
    if(busy)return;
    busy=true;message.textContent='';deviceStatus.textContent='';
    try{await action();}
    catch(error){(devices.open?deviceStatus:message).textContent=error.code==='protocol_version'?protocolMessage():error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/,'');}
    finally{busy=false;}
  }
  function stopCamera(){
    cameraGeneration++;
    cancelAnimationFrame(scanFrame);
    stream?.getTracks().forEach(track=>track.stop());
    stream=null;
    if(camera)camera.srcObject=null;
  }
  function makeChoices(selected=[]){
    const fieldset=document.createElement('fieldset');
    const legend=document.createElement('legend');legend.textContent='البيانات التي ستتزامن';fieldset.append(legend);
    for(const [value,label] of Object.entries(labels)){
      const row=document.createElement('label');row.className='settings-switch';
      const check=document.createElement('input');check.type='checkbox';check.value=value;
      check.checked=selected.includes(value);check.setAttribute('role','switch');
      const span=document.createElement('span');span.textContent=label;
      row.append(span,check);fieldset.append(row);
    }
    return fieldset;
  }
  function bindLocationChoice(select,choices){
    const location=choices.querySelector('input[value="location"]');
    const update=()=>{
      const allowed=select.value!=='desktop-to-phone';
      location.closest('label').hidden=!allowed;
      location.disabled=!allowed;
      if(!allowed)location.checked=false;
    };
    update();
    return update;
  }
  function editDevice(peer,state){
    editingDevice=true;
    deviceList.replaceChildren(note((window.mihrabLocale?.fragment('تعديل اتصال ') ?? 'تعديل اتصال ')+peer.host));
    if(!editDirection){
      editDirection=document.createElement('select');
      editDirection.id='sync-edit-direction';
      editDirection.className='select-field';
      editDirection.setAttribute('aria-label','اتجاه الربط');
      deviceList.append(editDirection);
      installCustomSelect(editDirection);
    }
    editDirection.replaceChildren(...Object.entries(directions)
      .filter(([value])=>state.links.length<=1||value==='phone-to-desktop')
      .map(([value,label])=>new Option(label,value)));
    editDirection.value=peer.link.direction;
    deviceList.append(editDirection.closest('.custom-select'));
    customSelects.get(editDirection)?.sync();
    const choices=makeChoices(peer.link.groups);
    editDirection.onchange=bindLocationChoice(editDirection,choices);
    const actions=document.createElement('div');actions.className='local-sync-actions';
    actions.append(button('حفظ خصائص الربط',async()=>{
      const groups=[...choices.querySelectorAll('input:checked:not(:disabled)')].map(input=>input.value);
      if(!groups.length)throw Error('اختر مجموعة بيانات واحدة على الأقل.');
      const updated=await api.syncConfigure(peer.link.desktopId,editDirection.value,groups);
      showDevices(updated);
      showSuccessFeedback('تم تحديث خصائص الربط.');
    },'btn-primary'),button('رجوع',async()=>showDevices(await api.syncStatus())));
    deviceList.append(choices,actions);
  }
  function showDevices(state){
    editingDevice=false;
    if(editDirection)customSelects.get(editDirection)?.close();
    deviceList.replaceChildren();
    const peers=mobile?state.links:state.linked?[{host:state.host,link:state.link}]:[];
    if(!peers.length){deviceList.append(note('لا توجد أجهزة مرتبطة.'));return;}
    for(const peer of peers){
      const row=document.createElement('div');row.className='local-sync-row';
      const details=directions[peer.link.direction]+' · '+peer.link.groups.map(group=>labels[group]).join('، ');
      const summary=(mobile?peer.protocolMismatch:state.protocolMismatch)?protocolMessage():mobile?(peer.conflicts?.length?(window.mihrabLocale?.fragment('تعارض: ') ?? 'تعارض: ')+peer.conflicts.map(group=>labels[group]).join('، '):
        peer.last?(window.mihrabLocale?.fragment('آخر اتصال ') ?? 'آخر اتصال ')+new Date(peer.last).toLocaleTimeString('ar'):'بانتظار اتصال'):
        state.online?(window.mihrabLocale?.fragment('بانتظار الهاتف على ') ?? 'بانتظار الهاتف على ')+state.host:'عنوان الشبكة غير متاح.';
      const actions=document.createElement('div');actions.className='local-sync-actions';
      if(mobile)actions.append(button('تعديل الاتصال',()=>editDevice(peer,state)));
      actions.append(button('فك الربط',async()=>{
        if(!(await mihrabConfirm(window.mihrabLocale.localize('فك ربط هذا الجهاز؟'),{title:window.mihrabLocale.localize('تأكيد فك الربط'),confirmText:window.mihrabLocale.localize('فك الربط'),danger:true})))return;
        await api.syncUnlink(mobile?peer.link.desktopId:undefined);
        devices.close();await render();showSuccessFeedback('تم فك ربط الجهاز.');
      },'btn-danger'));
      const card=deviceCard(mobile?(peer.desktopName||window.mihrabLocale.localize('الحاسوب المرتبط')):(peer.link?.phoneName||window.mihrabLocale.localize('الهاتف المرتبط')),{kind:mobile?'desktop':'phone',online:mobile?!!peer.last:state.online,direction:directions[peer.link.direction],groups:peer.link.groups.map(group=>labels[group]||group),status:summary,actions});
      row.append(card);
      deviceList.append(row);
    }
  }
  api.onSyncLinkChanged?.(state=>{
    showProtocolWarning(state);
    if(!panel.hidden&&document.getElementById('tab-settings').classList.contains('active'))run(render);
  });
  window.addEventListener('mihrab-sync-applied',()=>{
    if(devices.open&&!editingDevice)api.syncStatus().then(showDevices).catch(()=>{});
  });
  async function render(){
    const state=await api.syncStatus();
    showProtocolWarning(state);
    if(pairingSelect)customSelects.get(pairingSelect)?.close();
    content.replaceChildren();
    if(state.protocolMismatch||state.links?.some(peer=>peer.protocolMismatch)){
      const warning=note(protocolMessage());
      warning.setAttribute('role','status');
      content.append(warning);
    }
    if(mobile){
      if(state.links.length)content.append(button((window.mihrabLocale?.fragment('الأجهزة المرتبطة (') ?? 'الأجهزة المرتبطة (')+state.links.length+')',async()=>{
        showDevices(await api.syncStatus());
        devices.showModal();
      }));
      if(state.links.length)content.append(button('زامن الآن',async()=>{await api.syncNow();await render();}));
      if(state.candidate){
        content.append(note((window.mihrabLocale?.fragment('طابق الرمز ') ?? 'طابق الرمز ')+state.candidate+(window.mihrabLocale?.fragment(' في نافذة الحاسوب، ثم وافق عليه من الحاسوب.') ?? ' في نافذة الحاسوب، ثم وافق عليه من الحاسوب.')),
          button('إكمال الربط',async()=>{
            const result=await api.syncFinish();
            if(result.waiting)message.textContent='بانتظار موافقة الحاسوب.';
            else {await render();showSuccessFeedback('تم ربط الهاتف بالحاسوب.');}
          },'btn-primary'),
          button('إلغاء الدعوة',async()=>{await api.syncCancel();await render();}));
        return;
      }
      if(state.links.length>=4||state.links.some(peer=>peer.link.direction!=='phone-to-desktop'))return;
      const select=showSelect('اتجاه المزامنة',Object.entries(directions)
        .filter(([value])=>!state.links.length||value==='phone-to-desktop'));
      const choices=makeChoices();
      select.onchange=bindLocationChoice(select,choices);
      content.append(choices);
      const pair=async raw=>{
        const groups=[...choices.querySelectorAll('input:checked')].map(input=>input.value);
        if(!groups.length)throw Error('اختر مجموعة بيانات واحدة على الأقل.');
        if(!isInvite(raw))throw Error('استخدم رمز ربط محراب الظاهر على الحاسوب.');
        await api.syncPair(raw,select.value,groups);
        if(scanner.open)scanner.close();
        stopCamera();await render();
      };
      const file=document.createElement('input');file.type='file';file.accept='image/*';file.hidden=true;
      const canvas=document.createElement('canvas');
      const context=canvas.getContext('2d',{willReadFrequently:true});
      const decode=(image,crop=false)=>{
        const width=image.videoWidth||image.width,height=image.videoHeight||image.height;
        if(!width||!height)return null;
        const side=Math.min(width,height)*.88;
        const sw=crop?side:width,sh=crop?side:height;
        const scale=Math.min(1,(crop?1100:1800)/Math.max(sw,sh));
        canvas.width=Math.round(sw*scale);canvas.height=Math.round(sh*scale);
        context.drawImage(image,(width-sw)/2,(height-sh)/2,sw,sh,0,0,canvas.width,canvas.height);
        const data=context.getImageData(0,0,canvas.width,canvas.height);
        return window.jsQR(data.data,data.width,data.height,{inversionAttempts:'attemptBoth'})?.data;
      };
      file.onchange=()=>run(async()=>{
        if(!file.files[0])return;
        try{
          const bitmap=await createImageBitmap(file.files[0]);
          try{
            const raw=decode(bitmap)||decode(bitmap,true);
            if(!raw)throw Error('تعذر قراءة رمز QR من الصورة. جرّب صورة أقرب أو استخدم رمز الربط النصي.');
            await pair(raw);
          }finally{bitmap.close();}
        }finally{file.value='';}
      });
      const fallback=document.createElement('details');fallback.className='sync-text-fallback';
      const summary=document.createElement('summary');summary.textContent='إدخال رمز الربط النصي';
      const code=document.createElement('textarea');code.className='input-field';code.dir='ltr';
      code.rows=3;code.maxLength=768;code.spellcheck=false;code.autocomplete='off';
      code.setAttribute('aria-label','رمز الربط النصي من الحاسوب');
      fallback.append(summary,code,button('متابعة بالرمز النصي',()=>pair(decodeInvite(code.value))));
      const scanButton=button('مسح الرمز',async()=>{
        if(!choices.querySelector('input:checked'))throw Error('اختر مجموعة بيانات أولاً.');
        stopCamera();
        await api.syncCameraPermission();
        if(panel.hidden||!document.getElementById('tab-settings').classList.contains('active'))return;
        cameraStatus.textContent='ضع رمز محراب داخل المربع وقرّب الهاتف حتى يصبح الرمز واضحاً.';
        scanner.showModal();
        const generation=cameraGeneration;
        let captured;
        try{
          captured=await navigator.mediaDevices.getUserMedia({
            video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}},audio:false,
          });
          if(generation!==cameraGeneration||!scanner.open){captured.getTracks().forEach(track=>track.stop());return;}
          stream=captured;
          camera.srcObject=stream;
          await camera.play();
        }catch(error){
          if(scanner.open)scanner.close();
          stopCamera();throw error;
        }
        let lastScan=0,attempts=0;
        const scan=time=>{
          if(!stream||!scanner.open||generation!==cameraGeneration)return;
          if(time-lastScan>=180&&camera.readyState>=2){
            lastScan=time;
            const result=decode(camera,++attempts%3!==0);
            if(result&&isInvite(result)){
              stopCamera();
              cameraStatus.textContent='تم العثور على الرمز. جارٍ الاتصال بالحاسوب…';
              run(async()=>{
                try{await pair(result);}
                catch(error){if(scanner.open)scanner.close();throw error;}
              });
              return;
            }
            if(result)cameraStatus.textContent='هذا الرمز غير مخصص لربط محراب.';
          }
          scanFrame=requestAnimationFrame(scan);
        };
        scanFrame=requestAnimationFrame(scan);
      },'btn-primary sync-qr-button');
      scanButton.title='مسح رمز QR';
      scanButton.setAttribute('aria-label','مسح رمز QR');
      scanButton.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4v4h-3m-4 0v-3m7-4v1"/></svg>');
      content.append(scanButton,button('قراءة الرمز من صورة',()=>file.click()),file,fallback);
    }else{
      if(state.linked){
        const rowActions=document.createElement('div');rowActions.className='local-sync-actions';
        rowActions.append(button('فك الربط',async()=>{
            if(!(await mihrabConfirm(window.mihrabLocale.localize('فك ربط الهاتف؟'),{title:window.mihrabLocale.localize('تأكيد فك الربط'),confirmText:window.mihrabLocale.localize('فك الربط'),danger:true})))return;
            await api.syncUnlink();await render();showSuccessFeedback('تم فك ربط الهاتف.');
          },'btn-danger'));
        const phoneTitle=state.link?.phoneName||window.mihrabLocale.localize('الهاتف المرتبط');
        const row=deviceCard(phoneTitle,{
          kind:'phone',
          online:state.online,
          direction:directions[state.link.direction],
          groups:state.link.groups.map(group=>labels[group]||group),
          status:state.awaitingPhone?window.mihrabLocale.localize('بانتظار تأكيد الهاتف'):null,
          actions:rowActions,
        });
        content.append(row);
        return;
      }
      if(state.candidate){
        const candCard=document.createElement('div');candCard.className='sync-card sync-candidate-card';
        const title=document.createElement('p');title.className='sync-hero-title';
        title.textContent=state.candidate.phoneName?((window.mihrabLocale?.fragment('طلب ربط من ') ?? 'طلب ربط من ')+state.candidate.phoneName):'تأكيد ربط الهاتف';
        const codeEl=document.createElement('p');codeEl.className='sync-candidate-code';
        codeEl.textContent=String(state.candidate.code).replace(/(\d{3})(\d{3})/,'$1 $2');
        const sub=document.createElement('p');sub.className='sync-hero-sub';
        sub.textContent=directions[state.candidate.direction]+' · '+state.candidate.groups.map(group=>labels[group]||group).join('، ');
        const candActions=document.createElement('div');candActions.className='sync-stage-actions';
        candActions.append(
          button('تأكيد الربط',async()=>{await api.syncApprove(state.candidate.code);await render();showSuccessFeedback('تم تأكيد ربط الهاتف.');},'btn-primary'),
          button('إلغاء',async()=>{await api.syncUnlink();await render();},'btn-secondary')
        );
        candCard.append(title,codeEl,sub,candActions);
        content.append(candCard);
        return;
      }
      if(!state.addresses.length){content.append(note('لم يُعثر على عنوان شبكة محلية خاص.'));return;}

      const heroCard=document.createElement('div');heroCard.className='sync-card sync-hero-card';
      const badge=document.createElement('span');badge.className='sync-hero-badge';badge.setAttribute('aria-hidden','true');
      badge.innerHTML='<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M4 17v2a1 1 0 0 0 1 1h2M17 20h2a1 1 0 0 0 1-1v-2"/><rect x="7.5" y="7.5" width="3.5" height="3.5" rx=".5"/><rect x="13" y="7.5" width="3.5" height="3.5" rx=".5"/><rect x="7.5" y="13" width="3.5" height="3.5" rx=".5"/><path d="M13 13h1.5v1.5H13zM15.5 15.5H17V17h-1.5zM13 16.5h1.5"/></svg>';
      const heroTitle=document.createElement('p');heroTitle.className='sync-hero-title';heroTitle.textContent='اربط حاسوبك بالهاتف';
      const heroSub=document.createElement('p');heroSub.className='sync-hero-sub';heroSub.textContent='مزامنة محلية مباشرة ومشفّرة عبر نفس شبكة Wi-Fi.';
      const encPill=document.createElement('span');encPill.className='sync-encrypted-pill';
      encPill.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span>اتصال مشفّر TLS 1.3</span>';

      let chosenAddress=()=>state.addresses[0];
      let netPicker=null;
      if(state.addresses.length>1){
        const select=showSelect('عنوان الشبكة المحلية',state.addresses.map(address=>[address,address]));
        chosenAddress=()=>select.value;
        netPicker=document.createElement('div');netPicker.className='sync-network-picker';
        const netLabel=document.createElement('span');netLabel.textContent='عنوان الشبكة المحلية';
        netPicker.append(netLabel,select.closest('.custom-select'));
      }

      const startOffer=async(mode)=>{
        const offer=await api.syncOffer(chosenAddress());
        const encoded=encodeInvite(offer.qr);
        const stage=document.createElement('div');stage.className='sync-card sync-qr-stage';
        const title=document.createElement('p');title.className='sync-hero-title';
        title.textContent=mode==='text'?'رمز الربط النصي':'امسح الرمز بهاتفك';
        const sub=document.createElement('p');sub.className='sync-hero-sub';
        sub.textContent=mode==='text'?'انسخ الرمز وأدخله في تطبيق محراب على الهاتف خلال دقيقتين.':'افتح ربط الأجهزة على هاتفك وامسح الرمز خلال دقيقتين.';

        const copyInvite=async()=>{
          try{
            if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(encoded);
            else throw Error('fallback');
          }catch{
            const tmp=document.createElement('textarea');tmp.value=encoded;tmp.style.position='fixed';tmp.style.opacity='0';
            document.body.append(tmp);tmp.focus();tmp.select();document.execCommand('copy');tmp.remove();
          }
          showSuccessFeedback('تم نسخ رمز الربط المؤقت.');
        };

        const stageActions=document.createElement('div');stageActions.className='sync-stage-actions';
        if(mode==='text'){
          const box=document.createElement('div');box.className='sync-text-code-box';
          const code=document.createElement('textarea');code.className='input-field';code.dir='ltr';code.rows=3;
          code.readOnly=true;code.value=encoded;code.setAttribute('aria-label','رمز الربط النصي');
          box.append(code);
          const copyBtn=button('نسخ الرمز النصي',copyInvite,'btn-primary');
          const backBtn=button('إلغاء',async()=>{clearInterval(renderTimer);await render();},'btn-secondary');
          stageActions.append(copyBtn,backBtn);
          stage.append(title,sub,box,stageActions);
        }else{
          const frame=document.createElement('div');frame.className='sync-qr-frame';
          const image=document.createElement('img');image.className='local-sync-qr';image.alt='رمز اقتران محراب';image.src=offer.image;
          frame.append(image);
          const copyBtn=button('نسخ الرمز النصي',copyInvite,'btn-secondary');
          const backBtn=button('إلغاء',async()=>{clearInterval(renderTimer);await render();},'btn-secondary');
          stageActions.append(copyBtn,backBtn);
          stage.append(title,frame,sub,stageActions);
        }
        if(pairingSelect)customSelects.get(pairingSelect)?.close();
        content.replaceChildren(stage);
        const deadline=Date.now()+120000;
        clearInterval(renderTimer);
        renderTimer=setInterval(async()=>{
          if(panel.hidden||!document.getElementById('tab-settings').classList.contains('active')){
            clearInterval(renderTimer);return;
          }
          try{
            if((await api.syncStatus()).candidate||Date.now()>=deadline){
              clearInterval(renderTimer);await run(render);
            }
          }catch(error){clearInterval(renderTimer);message.textContent=error.message;}
        },1000);
      };

      const qrBtn=button('توليد رمز QR',()=>startOffer('qr'),'btn-primary');
      qrBtn.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M4 17v2a1 1 0 0 0 1 1h2M17 20h2a1 1 0 0 0 1-1v-2"/><path d="M7 12h10"/></svg>');
      const textBtn=button('توليد رمز نصي',()=>startOffer('text'),'btn-secondary');
      textBtn.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5h16v2M12 5v14m-3 0h6"/></svg>');

      const heroActions=document.createElement('div');heroActions.className='sync-hero-actions';
      heroActions.append(qrBtn,textBtn);
      heroCard.append(badge,heroTitle,heroSub,encPill,...(netPicker?[netPicker]:[]),heroActions);
      content.append(heroCard);
    }
  }
  document.getElementById('data-settings-section-sync').addEventListener('click',()=>run(render));
  const observer=new MutationObserver(()=>{
    if(panel.hidden||!document.getElementById('tab-settings').classList.contains('active')){
      if(scanner?.open)scanner.close();
      stopCamera();clearInterval(renderTimer);
    }
  });
  observer.observe(panel,{attributes:true,attributeFilter:['hidden']});
  observer.observe(document.getElementById('tab-settings'),{attributes:true,attributeFilter:['class']});
  window.addEventListener('pagehide',stopCamera);
  if(mobile)document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&scanner.open){scanner.close();stopCamera();}
  });
}
