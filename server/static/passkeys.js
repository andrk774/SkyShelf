'use strict'
// Browser JSON conversion is deliberately required. Older browsers keep
// the ordinary password form and never receive an enrollment prompt.
window.skyPasskeys=(()=>{
  let enabled=false
  const supported=window.isSecureContext&&location.protocol==='https:'&&window.PublicKeyCredential&&
    PublicKeyCredential.parseRequestOptionsFromJSON&&PublicKeyCredential.parseCreationOptionsFromJSON&&
    PublicKeyCredential.prototype.toJSON&&navigator.credentials
  const button=el('passkeyLogin')
  function visible(){
    button.hidden=!enabled||registering
  }
  const problem=err=>err.name==='NotAllowedError'||err.name==='InvalidStateError'?
    Error('Операция отменена или ключ недоступен. Попробуйте ещё раз или используйте пароль.'):err
  if(supported){
    fetch('/api/passkeys/config',{credentials:'omit',cache:'no-store',redirect:'error'})
      .then(r=>r.ok?r.json():{}).then(({origin})=>{
        enabled=origin===location.origin
        visible()
        if(enabled&&account&&page==='sessions')render()
      }).catch(()=>{})
  }
  button.onclick=async()=>{
    if(!enabled||registering||account)return
    const current=generation
    authBusy(true)
    alertText('authError','')
    try{
      const options=await api('passkeys/login','POST',{},true)
      const publicKey=PublicKeyCredential.parseRequestOptionsFromJSON(options)
      const credential=await navigator.credentials.get({publicKey})
      if(current!==generation||account||registering||!credential)return
      const result=await api('passkeys/login/finish','POST',{
        challenge:options.challenge,credential:credential.toJSON()
      },true)
      enter(result.token,result.user)
    }catch(error){if(current===generation)fail(problem(error))}
    finally{authBusy(false)}
  }
  async function manage(){
    if(!enabled)return
    const list=await api('passkeys')
    const view=modal('Ключи доступа',`<p>Добавляйте ключ только на доверенном устройстве. Пароль останется доступен для входа. После добавления ключ потребуется для изменения доступа и передачи данных. Ключ может синхронизироваться вашим менеджером паролей.</p>
      <form>
      <label>Текущий пароль<input required type="password" id="passkeyPassword" maxlength="128" autocomplete="current-password"></label>
      <button type="submit" id="passkeyAdd">Добавить ключ</button></form>
      ${list.length?'<h3>Зарегистрированные ключи</h3>':'<p>Ключей пока нет.</p>'}
      ${list.map(k=>`<div class="member"><div><b>Ключ ${esc(k.id.slice(0,8))}</b>
        <small>Создан ${date(k.created_at)} · ${k.used_at?'Вход '+date(k.used_at):'Входов ещё нет'}</small></div>
        <button type="button" data-key-id="${esc(k.id)}" class="danger">Отозвать</button></div>`).join('')}
      <small>Отзыв не закрывает активные сеансы. Их можно завершить в разделе «Устройства».</small>`)
    formAction(async()=>{
      const password=el('passkeyPassword').value
      el('passkeyPassword').value=''
      const options=await api('passkeys/enroll','POST',{password})
      if(view!==dialogVersion)return
      try{
        const publicKey=PublicKeyCredential.parseCreationOptionsFromJSON(options)
        const credential=await navigator.credentials.create({publicKey})
        if(view!==dialogVersion||!credential)return
        await api('passkeys/enroll/finish','POST',{challenge:options.challenge,credential:credential.toJSON()})
        if(view===dialogVersion)notice('Ключ доступа зарегистрирован.')
      }catch(err){throw problem(err)}
    })
    for(const remove of el('modalBody').querySelectorAll('[data-key-id]')){
      remove.onclick=()=>{
        const id=remove.dataset.keyId
        modal('Отозвать ключ '+id.slice(0,8)+'?',`<form><p>Для повторного подключения потребуется зарегистрировать ключ заново.</p>
          <label>Текущий пароль<input id="revokePassword" required type="password" autocomplete="current-password" maxlength="128"></label>
          <button type="submit" class="danger">Подтвердить отзыв</button></form>`)
        formAction(async()=>{
          const password=el('revokePassword').value
          el('revokePassword').value=''
          await api('passkeys/'+encodeURIComponent(id)+'/revoke','POST',{password})
          notice('Ключ отозван. Проверьте активные сеансы.')
        })
      }
    }
  }
  async function confirm(options){
    const publicKey=PublicKeyCredential.parseRequestOptionsFromJSON(options)
    try{
      const credential=await navigator.credentials.get({publicKey})
      if(!credential)throw Error('Не получено подтверждение действия.')
      return btoa(JSON.stringify({challenge:options.challenge,credential:credential.toJSON()}))
    }catch(err){throw problem(err)}
  }
  return {visible,manage,confirm,available:()=>enabled}
})()
